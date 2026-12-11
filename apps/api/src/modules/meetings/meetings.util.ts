/**
 * Pure helpers for meeting action-item tracking — across a project's meetings,
 * how many action items are still open, how many are overdue, and who is
 * carrying the open load. No NestJS/DB so it unit-tests directly, mirroring the
 * other analytics utilities.
 *
 * An action item has a status of open | in_progress | done | cancelled and an
 * optional free-text assignee and due date. For reporting:
 *   • open      = open + in_progress  (still outstanding)
 *   • done                            (completed)
 *   • cancelled is out of scope — excluded from the completion-rate denominator.
 * Overdue is day-granular (an item due today reads due all day, not overdue),
 * matching the RFI/submittal/NCR convention; due-soon is the window of days
 * from today (default 3), overdue excluded. Only OPEN items can be overdue or
 * due-soon. An empty / missing assignee is grouped under "Unassigned".
 */

export const ACTION_DUE_SOON_DAYS = 3;
export const UNASSIGNED = 'Unassigned';

export interface MeetingActionRow {
  status: string;
  due_date: string | null; // YYYY-MM-DD / ISO, or null
  assignee: string | null;
}

export interface AssigneeLoad {
  assignee: string;
  open: number; // open items owned
  overdue: number; // of those, overdue
}

export interface MeetingActionAnalytics {
  total: number;
  open: number; // open + in_progress
  done: number;
  cancelled: number;
  overdue: number; // open and past due
  dueSoon: number; // open and due within the window, not overdue
  /** done / (total − cancelled), as a 0–100 percent to 1dp; null when nothing is in scope. */
  completionRate: number | null;
  /** Open-item load per owner, worst first (most overdue, then most open, then name). */
  byAssignee: AssigneeLoad[];
}

const OPEN = new Set(['open', 'in_progress']);

/** Midnight-UTC epoch of a YYYY-MM-DD (or the date part of an ISO timestamp); NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const DAY_MS = 86_400_000;

function pct(n: number, d: number): number | null {
  if (d <= 0) return null;
  return Math.round((n / d) * 1000) / 10;
}

/**
 * Roll a project's meeting action items up into the open/done/overdue counts,
 * a completion rate, and a per-assignee open-load breakdown, at `nowIso`
 * (day-granular). Unknown statuses count toward the total but no bucket.
 * Pure — unit-testable.
 */
export function meetingActionAnalytics(
  rows: MeetingActionRow[],
  nowIso: string,
  dueSoonDays: number = ACTION_DUE_SOON_DAYS,
): MeetingActionAnalytics {
  const nowE = dayEpoch(nowIso);
  let open = 0;
  let done = 0;
  let cancelled = 0;
  let overdue = 0;
  let dueSoon = 0;

  const loads = new Map<string, AssigneeLoad>();

  for (const r of rows) {
    if (r.status === 'done') done += 1;
    else if (r.status === 'cancelled') cancelled += 1;

    if (!OPEN.has(r.status)) continue;
    open += 1;

    let isOverdue = false;
    const dueE = dayEpoch(r.due_date);
    if (Number.isFinite(dueE) && Number.isFinite(nowE)) {
      const daysRemaining = Math.round((dueE - nowE) / DAY_MS);
      if (daysRemaining < 0) {
        overdue += 1;
        isOverdue = true;
      } else if (daysRemaining <= dueSoonDays) {
        dueSoon += 1;
      }
    }

    const name = r.assignee && r.assignee.trim() ? r.assignee.trim() : UNASSIGNED;
    const load = loads.get(name);
    if (load) {
      load.open += 1;
      if (isOverdue) load.overdue += 1;
    } else {
      loads.set(name, { assignee: name, open: 1, overdue: isOverdue ? 1 : 0 });
    }
  }

  const byAssignee = [...loads.values()].sort(
    (a, b) => b.overdue - a.overdue || b.open - a.open || a.assignee.localeCompare(b.assignee),
  );

  return {
    total: rows.length,
    open,
    done,
    cancelled,
    overdue,
    dueSoon,
    completionRate: pct(done, rows.length - cancelled),
    byAssignee,
  };
}
