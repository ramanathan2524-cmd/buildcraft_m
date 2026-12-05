/**
 * Pure payroll maths: turning raw attendance into per-worker regular/overtime
 * hours and gross pay, and serialising a run to CSV. No NestJS/DB so the
 * aggregation, the wage application and the CSV escaping are unit-testable.
 */

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/** Decimal hours between two instants (never negative), rounded to 2dp. */
export function hoursBetween(checkInIso: string, checkOutIso: string): number {
  const ms = new Date(checkOutIso).getTime() - new Date(checkInIso).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return round2(ms / 3_600_000);
}

/** UTC calendar day (YYYY-MM-DD) an instant falls on — the grouping key. */
export function dayKey(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

/** Inclusive date-range membership on the check-in's calendar day. */
export function inPeriod(iso: string, periodStart: string, periodEnd: string): boolean {
  const d = dayKey(iso);
  return d >= periodStart && d <= periodEnd;
}

export interface AttendanceRecord {
  user_id: string;
  check_in_at: string;
  check_out_at: string | null;
}

/**
 * Group closed attendance (check_out present) that falls in the period into a
 * list of per-day hour totals per user. Multiple sessions in one day are summed
 * into that day's total, so overtime is computed per day downstream.
 */
export function aggregateDailyHours(
  records: AttendanceRecord[],
  periodStart: string,
  periodEnd: string,
): Map<string, number[]> {
  // user -> day -> summed hours
  const byUser = new Map<string, Map<string, number>>();
  for (const r of records) {
    if (!r.check_out_at) continue;
    if (!inPeriod(r.check_in_at, periodStart, periodEnd)) continue;
    const h = hoursBetween(r.check_in_at, r.check_out_at);
    if (h <= 0) continue;
    const day = dayKey(r.check_in_at);
    const days = byUser.get(r.user_id) ?? new Map<string, number>();
    days.set(day, round2((days.get(day) ?? 0) + h));
    byUser.set(r.user_id, days);
  }
  const out = new Map<string, number[]>();
  for (const [user, days] of byUser) out.set(user, [...days.values()]);
  return out;
}

export interface WageTerms {
  hourlyRate: number;
  overtimeMultiplier: number; // e.g. 1.5
  standardDailyHours: number; // overtime threshold per day
}

export interface PayLine {
  regularHours: number;
  overtimeHours: number;
  daysWorked: number;
  grossPay: number;
}

/**
 * Apply wage terms to a worker's per-day hours: hours up to the daily standard
 * are regular, the rest overtime (paid at the multiplier). Gross is decimal-safe.
 */
export function computeLine(perDayHours: number[], terms: WageTerms): PayLine {
  let regular = 0;
  let overtime = 0;
  let days = 0;
  const std = terms.standardDailyHours;
  for (const h of perDayHours) {
    if (h <= 0) continue;
    days += 1;
    regular += Math.min(h, std);
    overtime += Math.max(0, h - std);
  }
  regular = round2(regular);
  overtime = round2(overtime);
  const gross = round4(regular * terms.hourlyRate + overtime * terms.hourlyRate * terms.overtimeMultiplier);
  return { regularHours: regular, overtimeHours: overtime, daysWorked: days, grossPay: gross };
}

/**
 * Flat pay for approved paid-leave days in the period: a leave day is paid at
 * the worker's standard daily hours × hourly rate (no overtime). Decimal-safe.
 */
export function leavePay(leaveDays: number, hourlyRate: number, standardDailyHours: number): number {
  if (leaveDays <= 0 || hourlyRate <= 0) return 0;
  return round4(leaveDays * standardDailyHours * hourlyRate);
}

/** RFC-4180-ish CSV: quote a cell only when it contains "," | '"' | newline. */
export function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: Array<Array<string | number | null>>): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return lines.join('\r\n');
}
