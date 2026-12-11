/**
 * Pure helpers for labour / attendance analytics over a set of attendance
 * records — headcount, shifts, hours worked and a per-day labour histogram.
 * No NestJS/DB so it unit-tests directly, mirroring the other analytics
 * utilities. Unlike the day-granular worklist maths, this one does real
 * time arithmetic over check-in/out instants.
 *
 * A record is a shift: a check-in, and (once the worker checks out) a check-out.
 * A shift with no check_out is still OPEN — it counts toward headcount and the
 * day histogram but contributes no hours yet. Hours come only from completed
 * shifts: max(check_out − check_in, 0), so a bad clock that runs backwards
 * cannot subtract hours. Days are bucketed by the check-in instant in UTC, to
 * match callers that pass UTC-normalised timestamps.
 */

export interface AttendanceRow {
  user_id: string;
  check_in_at: string; // ISO 8601 (UTC) instant
  check_out_at: string | null; // ISO 8601 (UTC) instant, or null while open
  gps_exception: boolean;
}

export interface DayLabour {
  date: string; // YYYY-MM-DD (UTC) of check-in
  workers: number; // distinct workers who checked in that day
  shifts: number; // shifts started that day
  hours: number; // hours from that day's completed shifts, 2dp
}

export interface AttendanceAnalytics {
  totalShifts: number;
  uniqueWorkers: number; // distinct workers across the whole set
  completedShifts: number; // checked out
  openShifts: number; // no check-out yet
  totalHours: number; // sum over completed shifts, 2dp
  avgShiftHours: number | null; // totalHours / completedShifts, 2dp; null when none completed
  gpsExceptions: number; // shifts flagged with a GPS exception
  byDay: DayLabour[]; // chronological by UTC check-in date
}

const HOUR_MS = 3_600_000;

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

/** Shift length in hours from two ISO instants; 0 if either is unparseable or negative. */
function shiftHours(checkIn: string, checkOut: string): number {
  const a = Date.parse(checkIn);
  const b = Date.parse(checkOut);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, (b - a) / HOUR_MS);
}

/** UTC calendar day (YYYY-MM-DD) of an ISO instant; empty string if unparseable. */
function utcDay(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toISOString().slice(0, 10);
}

interface DayAcc {
  workers: Set<string>;
  shifts: number;
  hours: number;
}

/**
 * Roll a set of attendance records up into headcount, shift and hours totals
 * plus a per-day labour histogram. Pure — unit-testable.
 */
export function attendanceAnalytics(rows: AttendanceRow[]): AttendanceAnalytics {
  const workers = new Set<string>();
  const days = new Map<string, DayAcc>();
  let completedShifts = 0;
  let openShifts = 0;
  let totalHours = 0;
  let gpsExceptions = 0;

  for (const r of rows) {
    workers.add(r.user_id);
    if (r.gps_exception) gpsExceptions += 1;

    let hours = 0;
    if (r.check_out_at) {
      completedShifts += 1;
      hours = shiftHours(r.check_in_at, r.check_out_at);
      totalHours += hours;
    } else {
      openShifts += 1;
    }

    const day = utcDay(r.check_in_at);
    if (day) {
      let acc = days.get(day);
      if (!acc) {
        acc = { workers: new Set(), shifts: 0, hours: 0 };
        days.set(day, acc);
      }
      acc.workers.add(r.user_id);
      acc.shifts += 1;
      acc.hours += hours;
    }
  }

  const byDay: DayLabour[] = [...days.entries()]
    .map(([date, acc]) => ({ date, workers: acc.workers.size, shifts: acc.shifts, hours: round2(acc.hours) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalShifts: rows.length,
    uniqueWorkers: workers.size,
    completedShifts,
    openShifts,
    totalHours: round2(totalHours),
    avgShiftHours: completedShifts > 0 ? round2(totalHours / completedShifts) : null,
    gpsExceptions,
    byDay,
  };
}
