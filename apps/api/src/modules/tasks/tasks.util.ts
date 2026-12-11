/**
 * Pure helpers for task analytics — the status & priority mix of a project's
 * tasks, how much work is active vs completed, and the overdue / due-soon /
 * blocked / high-priority pressure on the active work. No NestJS/DB so it
 * unit-tests directly, mirroring the other analytics utilities.
 *
 * Status machine (see the task DTO/service):
 *   open → in_progress → done → verified, with blocked and cancelled branches.
 * For reporting:
 *   • active    = open + in_progress + blocked  (work still to do)
 *   • completed = done + verified               (work finished)
 *   • cancelled is out of scope — excluded from the completion-rate denominator.
 * Overdue is day-granular (a task due today reads due all day, not overdue),
 * matching the RFI/submittal/NCR worklist convention; due-soon is the window
 * of days from today (default 3), overdue excluded.
 */

export const TASK_DUE_SOON_DAYS = 3;

export interface TaskAnalyticsRow {
  status: string;
  priority: string;
  due_at: string | null; // ISO timestamp (date part used), or null
}

export interface TaskStatusMix {
  open: number;
  in_progress: number;
  blocked: number;
  done: number;
  verified: number;
  cancelled: number;
}

export interface TaskPriorityMix {
  low: number;
  medium: number;
  high: number;
  urgent: number;
}

export interface TaskAnalytics {
  total: number;
  active: number; // open + in_progress + blocked
  completed: number; // done + verified
  blocked: number;
  overdue: number; // active and past due
  dueSoon: number; // active and due within the window (today..+window), not overdue
  highPriorityActive: number; // active and high/urgent priority
  byStatus: TaskStatusMix;
  byPriority: TaskPriorityMix;
  /** completed / (total − cancelled), as a 0–100 percent to 1dp; null when nothing is in scope. */
  completionRate: number | null;
}

const ACTIVE = new Set(['open', 'in_progress', 'blocked']);
const COMPLETED = new Set(['done', 'verified']);
const HIGH_PRIORITY = new Set(['high', 'urgent']);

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

function emptyStatus(): TaskStatusMix {
  return { open: 0, in_progress: 0, blocked: 0, done: 0, verified: 0, cancelled: 0 };
}
function emptyPriority(): TaskPriorityMix {
  return { low: 0, medium: 0, high: 0, urgent: 0 };
}

/**
 * Roll a project's task rows up into the status/priority mix, the active vs
 * completed split, and the overdue / due-soon / blocked / high-priority pressure
 * on the active work, at `nowIso` (day-granular). Unknown status/priority values
 * count toward the total but no bucket. Pure — unit-testable.
 */
export function taskAnalytics(
  rows: TaskAnalyticsRow[],
  nowIso: string,
  dueSoonDays: number = TASK_DUE_SOON_DAYS,
): TaskAnalytics {
  const byStatus = emptyStatus();
  const byPriority = emptyPriority();
  const nowE = dayEpoch(nowIso);

  let active = 0;
  let completed = 0;
  let blocked = 0;
  let cancelled = 0;
  let overdue = 0;
  let dueSoon = 0;
  let highPriorityActive = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof TaskStatusMix] += 1;
    if (r.priority in byPriority) byPriority[r.priority as keyof TaskPriorityMix] += 1;

    const isActive = ACTIVE.has(r.status);
    if (isActive) active += 1;
    if (COMPLETED.has(r.status)) completed += 1;
    if (r.status === 'blocked') blocked += 1;
    if (r.status === 'cancelled') cancelled += 1;

    if (isActive) {
      if (HIGH_PRIORITY.has(r.priority)) highPriorityActive += 1;
      const dueE = dayEpoch(r.due_at);
      if (Number.isFinite(dueE) && Number.isFinite(nowE)) {
        const daysRemaining = Math.round((dueE - nowE) / DAY_MS);
        if (daysRemaining < 0) overdue += 1;
        else if (daysRemaining <= dueSoonDays) dueSoon += 1;
      }
    }
  }

  return {
    total: rows.length,
    active,
    completed,
    blocked,
    overdue,
    dueSoon,
    highPriorityActive,
    byStatus,
    byPriority,
    completionRate: pct(completed, rows.length - cancelled),
  };
}
