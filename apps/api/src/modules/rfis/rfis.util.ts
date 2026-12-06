/**
 * Pure helpers for RFI response tracking — the day-granular due/overdue state of
 * an RFI and the overdue worklist. No NestJS/DB so they unit-test directly.
 *
 * Everything is judged on calendar days (the `due_date` is a DATE and the server
 * day is the reference), matching the lead follow-up convention: an RFI due today
 * reads as due all day, not overdue the instant a time passes.
 */

/** Days before the due date within which an open RFI counts as "due soon". */
export const RFI_DUE_SOON_DAYS = 3;

export type RfiResponseState =
  | 'no_due_date' // open, no due date set — nothing to track
  | 'on_track' // open, due further out than the due-soon window
  | 'due_soon' // open, due within the window (today included)
  | 'overdue' // open, past due
  | 'answered' // answered (terminal for response tracking)
  | 'closed'; // closed

export interface RfiResponseInput {
  status: string;
  due_date: string | null;
  answered_at: string | null;
}

export interface RfiResponse {
  state: RfiResponseState;
  dueDate: string | null;
  /** Whole days from today to the due date; negative = overdue. Null when untracked. */
  daysRemaining: number | null;
  /** Open & past due. */
  overdue: boolean;
  /** For an answered RFI that had a due date: whether it was answered after it. Null otherwise. */
  answeredLate: boolean | null;
}

/** Midnight-UTC epoch of a YYYY-MM-DD (or the date part of an ISO timestamp); NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole-day difference `a - b` (both YYYY-MM-DD / ISO), or null if either is unparseable. */
function dayDiff(a: string | null | undefined, b: string | null | undefined): number | null {
  const ea = dayEpoch(a);
  const eb = dayEpoch(b);
  if (!Number.isFinite(ea) || !Number.isFinite(eb)) return null;
  return Math.round((ea - eb) / 86_400_000);
}

/**
 * Classify an RFI's response state relative to `nowIso` (day-granular). Closed
 * and answered are terminal; an answered RFI with a due date reports whether it
 * was answered late. An open RFI with a due date is overdue (past), due_soon
 * (within the window, today counts) or on_track; with no due date it is untracked.
 */
export function rfiResponseState(
  rfi: RfiResponseInput,
  nowIso: string,
  dueSoonDays: number = RFI_DUE_SOON_DAYS,
): RfiResponse {
  const dueDate = rfi.due_date ?? null;
  if (rfi.status === 'closed') {
    return { state: 'closed', dueDate, daysRemaining: null, overdue: false, answeredLate: lateness(rfi) };
  }
  if (rfi.status === 'answered') {
    return { state: 'answered', dueDate, daysRemaining: null, overdue: false, answeredLate: lateness(rfi) };
  }
  // Open.
  if (!dueDate) return { state: 'no_due_date', dueDate: null, daysRemaining: null, overdue: false, answeredLate: null };
  const daysRemaining = dayDiff(dueDate, nowIso);
  if (daysRemaining === null) {
    return { state: 'no_due_date', dueDate, daysRemaining: null, overdue: false, answeredLate: null };
  }
  const window = Math.max(0, dueSoonDays);
  const state: RfiResponseState = daysRemaining < 0 ? 'overdue' : daysRemaining <= window ? 'due_soon' : 'on_track';
  return { state, dueDate, daysRemaining, overdue: daysRemaining < 0, answeredLate: null };
}

/** Whether an answered RFI with a due date was answered after it (null if not applicable). */
function lateness(rfi: RfiResponseInput): boolean | null {
  if (!rfi.due_date || !rfi.answered_at) return null;
  const diff = dayDiff(rfi.answered_at, rfi.due_date);
  return diff === null ? null : diff > 0;
}

// ── Overdue worklist ────────────────────────────────────────────────────────────

export interface RfiWorklistRow extends RfiResponseInput {
  id: string;
  number: string;
  subject: string;
  project_id: string;
  priority: string;
  assignee_id: string | null;
}

export interface RfiWorklistItem {
  id: string;
  number: string;
  subject: string;
  projectId: string;
  priority: string;
  assigneeId: string | null;
  state: 'overdue' | 'due_soon';
  dueDate: string;
  daysRemaining: number;
}

/**
 * The actionable RFI worklist: open RFIs with a due date that are overdue or due
 * soon, most-urgent-first (overdue before due-soon, then fewest days remaining,
 * then number). On-track and un-dated RFIs are left off. Pure — `now` and the
 * window are passed in, so it unit-tests directly.
 */
export function buildRfiResponseWorklist(
  rows: RfiWorklistRow[],
  nowIso: string,
  dueSoonDays: number = RFI_DUE_SOON_DAYS,
): RfiWorklistItem[] {
  const items: RfiWorklistItem[] = [];
  for (const r of rows) {
    const resp = rfiResponseState(r, nowIso, dueSoonDays);
    if ((resp.state === 'overdue' || resp.state === 'due_soon') && resp.dueDate && resp.daysRemaining !== null) {
      items.push({
        id: r.id,
        number: r.number,
        subject: r.subject,
        projectId: r.project_id,
        priority: r.priority,
        assigneeId: r.assignee_id,
        state: resp.state,
        dueDate: resp.dueDate,
        daysRemaining: resp.daysRemaining,
      });
    }
  }
  const rank = (s: 'overdue' | 'due_soon') => (s === 'overdue' ? 1 : 0);
  items.sort(
    (a, b) => rank(b.state) - rank(a.state) || a.daysRemaining - b.daysRemaining || a.number.localeCompare(b.number),
  );
  return items;
}
