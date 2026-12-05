/**
 * Pure leave logic: working-day counting over an inclusive date range, the
 * request state machine, cancellation eligibility, and balance maths. No
 * NestJS/DB so it is fully unit-testable. Working days exclude weekends and
 * any org-defined public holidays passed in (see 0055_holidays.sql).
 */

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

const DAY_MS = 86_400_000;

/** Parse a YYYY-MM-DD date as UTC midnight. */
function parseDay(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`);
}

/** Format a UTC timestamp back to a YYYY-MM-DD key. */
function dayKey(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * A single date is a working day when it is Mon–Fri and not present in
 * `holidays` (a set of YYYY-MM-DD keys). Unparseable dates are not working days.
 */
export function isWorkingDay(dayIso: string, holidays?: ReadonlySet<string>): boolean {
  const t = parseDay(dayIso);
  if (!Number.isFinite(t)) return false;
  const dow = new Date(t).getUTCDay(); // 0 Sun … 6 Sat
  if (dow === 0 || dow === 6) return false;
  return !holidays?.has(dayKey(t));
}

/**
 * Count Mon–Fri days in [start, end] inclusive, excluding any date present in
 * `holidays` (a set of YYYY-MM-DD keys). Returns 0 if the range is invalid
 * (end before start) or unparseable.
 */
export function workingDaysBetween(startIso: string, endIso: string, holidays?: ReadonlySet<string>): number {
  const start = parseDay(startIso);
  const end = parseDay(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  let days = 0;
  for (let t = start; t <= end; t += DAY_MS) {
    if (isWorkingDay(dayKey(t), holidays)) days += 1;
  }
  return days;
}

/**
 * Working days charged for a request. A half day covers a single date and
 * counts 0.5 if that date is a working day, else 0. A whole-day request counts
 * the working days in [start, end] inclusive.
 */
export function requestWorkingDays(
  startIso: string,
  endIso: string,
  halfDay: boolean,
  holidays?: ReadonlySet<string>,
): number {
  if (halfDay) return isWorkingDay(startIso, holidays) ? 0.5 : 0;
  return workingDaysBetween(startIso, endIso, holidays);
}

/** Two inclusive date ranges overlap on at least one day. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return parseDay(aStart) <= parseDay(bEnd) && parseDay(bStart) <= parseDay(aEnd);
}

const TRANSITIONS: Record<LeaveStatus, LeaveStatus[]> = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['cancelled'],
  rejected: [],
  cancelled: [],
};

/** Returns an error message if the status move is not allowed, else null. */
export function transitionError(from: LeaveStatus, to: LeaveStatus): string | null {
  return TRANSITIONS[from].includes(to) ? null : `cannot move a ${from} request to ${to}`;
}

/**
 * The requester may cancel while pending, or cancel an approved request only
 * while it has not yet started (start strictly after today).
 */
export function canCancel(status: LeaveStatus, startIso: string, todayIso: string): boolean {
  if (status === 'pending') return true;
  if (status === 'approved') return parseDay(startIso) > parseDay(todayIso);
  return false;
}

export type AccrualMode = 'annual' | 'monthly';

/** Round to one decimal place (leave is tracked to 0.1 of a day). */
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Entitlement accrued by `asOf` for an annual quota:
 *   • 'annual'  → the whole quota from the start of the year.
 *   • 'monthly' → 1/12 of the quota per elapsed month (Jan = 1/12 … Dec = 12/12).
 * An unknown mode is treated as 'annual'. Negative quotas clamp to 0.
 */
export function accruedQuota(annualQuota: number, accrual: AccrualMode | string, asOfIso: string): number {
  if (!Number.isFinite(annualQuota) || annualQuota <= 0) return 0;
  if (accrual !== 'monthly') return annualQuota;
  const t = parseDay(asOfIso);
  const monthsElapsed = Number.isFinite(t) ? new Date(t).getUTCMonth() + 1 : 12; // 1..12
  return round1((annualQuota * monthsElapsed) / 12);
}

/**
 * Days carried from the prior year: the prior year's unused entitlement
 * (quota − approved), never negative, capped at `cap`. A zero cap carries
 * nothing. Rounded to 0.1.
 */
export function carryForward(priorQuota: number, priorUsed: number, cap: number): number {
  if (!Number.isFinite(cap) || cap <= 0) return 0;
  const unused = Math.max(0, (Number(priorQuota) || 0) - (Number(priorUsed) || 0));
  return round1(Math.min(unused, cap));
}

export interface Balance {
  quota: number;
  used: number;
  remaining: number;
}

/** Remaining = quota − approved working days (never below the negative of overuse). */
export function computeBalance(quotaDays: number, approvedDays: number): Balance {
  return { quota: quotaDays, used: approvedDays, remaining: round1(quotaDays - approvedDays) };
}
