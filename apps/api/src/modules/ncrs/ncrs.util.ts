/**
 * Pure helpers for NCR close tracking — the day-granular due/overdue state of an
 * unresolved non-conformance report and the actionable close-out worklist. No
 * NestJS/DB so they unit-test directly, mirroring the RFI/submittal helpers.
 *
 * An NCR carries a `due_date` DATE: the date by which the non-conformance must
 * be closed out. State is judged on calendar days against the server day, so an
 * NCR due today reads as due all day, not overdue the instant a time passes —
 * the same convention the RFI, submittal and lead follow-ups use.
 */

/** Days before `due_date` within which an unresolved NCR counts as "due soon". */
export const NCR_DUE_SOON_DAYS = 3;

/** NCR statuses still awaiting close-out (the clock runs); the rest are terminal. */
const ACTIVE_STATUSES = new Set(['open', 'in_progress']);

export type NcrCloseState =
  | 'no_due_date' // active, no due_date set — nothing to track
  | 'on_track' // active, due further out than the due-soon window
  | 'due_soon' // active, due within the window (today included)
  | 'overdue' // active, past due_date
  | 'resolved'; // resolved / verified / closed (terminal for close tracking)

export interface NcrCloseInput {
  status: string;
  due_date: string | null;
}

export interface NcrClose {
  state: NcrCloseState;
  dueDate: string | null;
  /** Whole days from today to `due_date`; negative = overdue. Null when untracked. */
  daysRemaining: number | null;
  /** Active & past due. */
  overdue: boolean;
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
 * Classify an NCR's close-out state relative to `nowIso` (day-granular). A
 * resolved / verified / closed NCR is terminal. An active (open / in_progress)
 * NCR with a `due_date` is overdue (past), due_soon (within the window, today
 * counts) or on_track; with no `due_date` it is untracked.
 */
export function ncrCloseState(
  ncr: NcrCloseInput,
  nowIso: string,
  dueSoonDays: number = NCR_DUE_SOON_DAYS,
): NcrClose {
  const dueDate = ncr.due_date ?? null;
  if (!ACTIVE_STATUSES.has(ncr.status)) {
    return { state: 'resolved', dueDate, daysRemaining: null, overdue: false };
  }
  // Active (open / in_progress).
  if (!dueDate) return { state: 'no_due_date', dueDate: null, daysRemaining: null, overdue: false };
  const daysRemaining = dayDiff(dueDate, nowIso);
  if (daysRemaining === null) {
    return { state: 'no_due_date', dueDate, daysRemaining: null, overdue: false };
  }
  const window = Math.max(0, dueSoonDays);
  const state: NcrCloseState = daysRemaining < 0 ? 'overdue' : daysRemaining <= window ? 'due_soon' : 'on_track';
  return { state, dueDate, daysRemaining, overdue: daysRemaining < 0 };
}

// ── Close-out worklist ──────────────────────────────────────────────────────────

export interface NcrWorklistRow extends NcrCloseInput {
  id: string;
  number: string;
  title: string;
  project_id: string;
  severity: string | null;
  assignee_id: string | null;
}

export interface NcrWorklistItem {
  id: string;
  number: string;
  title: string;
  projectId: string;
  severity: string | null;
  assigneeId: string | null;
  state: 'overdue' | 'due_soon';
  dueDate: string;
  daysRemaining: number;
}

/**
 * The actionable NCR close-out worklist: active NCRs with a `due_date` that are
 * overdue or due soon, most-urgent-first (overdue before due-soon, then fewest
 * days remaining, then number). On-track and un-dated NCRs are left off. Pure —
 * `now` and the window are passed in, so it unit-tests directly.
 */
export function buildNcrCloseWorklist(
  rows: NcrWorklistRow[],
  nowIso: string,
  dueSoonDays: number = NCR_DUE_SOON_DAYS,
): NcrWorklistItem[] {
  const items: NcrWorklistItem[] = [];
  for (const r of rows) {
    const close = ncrCloseState(r, nowIso, dueSoonDays);
    if ((close.state === 'overdue' || close.state === 'due_soon') && close.dueDate && close.daysRemaining !== null) {
      items.push({
        id: r.id,
        number: r.number,
        title: r.title,
        projectId: r.project_id,
        severity: r.severity,
        assigneeId: r.assignee_id,
        state: close.state,
        dueDate: close.dueDate,
        daysRemaining: close.daysRemaining,
      });
    }
  }
  const rank = (s: 'overdue' | 'due_soon') => (s === 'overdue' ? 1 : 0);
  items.sort(
    (a, b) => rank(b.state) - rank(a.state) || a.daysRemaining - b.daysRemaining || a.number.localeCompare(b.number),
  );
  return items;
}
