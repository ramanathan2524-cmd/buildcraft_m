/**
 * Pure helpers for planned-maintenance (PPM) compliance — of the maintenance
 * work orders raised from the schedules, how many are still open, how many are
 * overdue, and (the metric that matters for PPM) how many were completed ON
 * TIME. No NestJS/DB so it unit-tests directly, mirroring the other analytics
 * utilities.
 *
 * A work order has a status of open | completed | verified | cancelled, a due
 * date, and — once done — a completed_at timestamp. For reporting:
 *   • open      = open                 (still outstanding)
 *   • done      = completed + verified (work carried out)
 *   • cancelled is out of scope — excluded from the compliance denominator.
 * Overdue/due-soon apply to OPEN orders only, day-granular (an order due today
 * reads due all day, not overdue), matching the shared convention. On-time is
 * judged over DONE orders that recorded a completion date: done on or before
 * the due date. The due-soon window defaults to 7 days (a maintenance horizon).
 */

export const PPM_DUE_SOON_DAYS = 7;

export interface WorkOrderRow {
  status: string;
  due_date: string | null; // YYYY-MM-DD / ISO
  completed_at: string | null; // ISO timestamp (date part used), or null
}

export interface WorkOrderStatusMix {
  open: number;
  completed: number;
  verified: number;
  cancelled: number;
}

export interface MaintenanceCompliance {
  total: number;
  open: number;
  done: number; // completed + verified
  cancelled: number;
  overdue: number; // open and past due
  dueSoon: number; // open and due within the window, not overdue
  /** done / (total − cancelled), as a 0–100 percent to 1dp; null when nothing is in scope. */
  completionRate: number | null;
  /** of done orders with a completion date, the share done on/before due; null when none. */
  onTimeRate: number | null;
  byStatus: WorkOrderStatusMix;
}

const DONE = new Set(['completed', 'verified']);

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

function emptyStatus(): WorkOrderStatusMix {
  return { open: 0, completed: 0, verified: 0, cancelled: 0 };
}

/**
 * Roll a set of maintenance work orders up into the status mix, the open/done
 * split, overdue/due-soon pressure, a completion rate and an on-time rate, at
 * `nowIso` (day-granular). Unknown statuses count toward the total but no
 * bucket. Pure — unit-testable.
 */
export function maintenanceCompliance(
  rows: WorkOrderRow[],
  nowIso: string,
  dueSoonDays: number = PPM_DUE_SOON_DAYS,
): MaintenanceCompliance {
  const byStatus = emptyStatus();
  const nowE = dayEpoch(nowIso);

  let open = 0;
  let done = 0;
  let cancelled = 0;
  let overdue = 0;
  let dueSoon = 0;
  let doneWithDate = 0;
  let onTime = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof WorkOrderStatusMix] += 1;

    if (r.status === 'cancelled') cancelled += 1;

    if (r.status === 'open') {
      open += 1;
      const dueE = dayEpoch(r.due_date);
      if (Number.isFinite(dueE) && Number.isFinite(nowE)) {
        const daysRemaining = Math.round((dueE - nowE) / DAY_MS);
        if (daysRemaining < 0) overdue += 1;
        else if (daysRemaining <= dueSoonDays) dueSoon += 1;
      }
    } else if (DONE.has(r.status)) {
      done += 1;
      const completedE = dayEpoch(r.completed_at);
      const dueE = dayEpoch(r.due_date);
      if (Number.isFinite(completedE) && Number.isFinite(dueE)) {
        doneWithDate += 1;
        if (completedE <= dueE) onTime += 1;
      }
    }
  }

  return {
    total: rows.length,
    open,
    done,
    cancelled,
    overdue,
    dueSoon,
    completionRate: pct(done, rows.length - cancelled),
    onTimeRate: pct(onTime, doneWithDate),
    byStatus,
  };
}
