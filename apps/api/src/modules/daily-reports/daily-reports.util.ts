/**
 * Pure helpers for daily-report coverage — over a calendar window, how many
 * site days have a *submitted* daily report, which are still in draft, and which
 * are missing entirely. This is the compliance view: are the site teams actually
 * filing their daily reports? No NestJS/DB so it unit-tests directly, mirroring
 * the inspection / safety analytics utilities.
 *
 * A daily report is one row per project per calendar day, with a status of
 * `draft` or `submitted`. A day counts as covered only once its report is
 * submitted; a day with only a draft is reported separately so it reads as
 * "started but not filed", not as done and not as missing.
 */

export interface ReportCoverageRow {
  report_date: string; // YYYY-MM-DD (or an ISO timestamp — the date part is used)
  status: string; // draft | submitted
}

export interface ReportCoverageWindow {
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
}

export interface ReportCoverage {
  windowStart: string;
  windowEnd: string;
  windowDays: number;
  submittedDays: number;
  draftDays: number; // days whose only report is still a draft
  missingDays: number;
  /** The days with no report at all (YYYY-MM-DD), newest first — the follow-up list. */
  missingDates: string[];
  /** submittedDays / windowDays, as a 0–100 percent to 1dp; null for an empty window. */
  coverageRate: number | null;
  /** Consecutive submitted days counting back from windowEnd (0 if the last day is not submitted). */
  currentStreak: number;
  /** Latest day in the window with a submitted report, or null. */
  lastSubmittedDate: string | null;
}

/** Midnight-UTC epoch of a YYYY-MM-DD (or the date part of an ISO timestamp); NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const DAY_MS = 86_400_000;
/** Defensive cap so a pathological window can't spin forever; the service passes far less. */
const MAX_WINDOW_DAYS = 1000;

function toYmd(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

/**
 * Coverage of a [start, end] inclusive calendar window by the given report rows.
 * Unparseable window bounds, or start after end, yield an empty window (0 days,
 * null rate). Rows outside the window, and rows with an unparseable date, are
 * ignored. `submitted` on any report for a day wins over a `draft`. Pure.
 */
export function reportCoverage(rows: ReportCoverageRow[], window: ReportCoverageWindow): ReportCoverage {
  const startE = dayEpoch(window.start);
  const endE = dayEpoch(window.end);
  const empty: ReportCoverage = {
    windowStart: window.start,
    windowEnd: window.end,
    windowDays: 0,
    submittedDays: 0,
    draftDays: 0,
    missingDays: 0,
    missingDates: [],
    coverageRate: null,
    currentStreak: 0,
    lastSubmittedDate: null,
  };
  if (!Number.isFinite(startE) || !Number.isFinite(endE) || endE < startE) return empty;

  // Best status seen per day within the window: 'submitted' beats 'draft'.
  const byDay = new Map<number, 'submitted' | 'draft'>();
  for (const r of rows) {
    const e = dayEpoch(r.report_date);
    if (!Number.isFinite(e) || e < startE || e > endE) continue;
    if (r.status === 'submitted') byDay.set(e, 'submitted');
    else if (r.status === 'draft' && byDay.get(e) !== 'submitted') byDay.set(e, 'draft');
  }

  let windowDays = 0;
  let submittedDays = 0;
  let draftDays = 0;
  const missingDates: string[] = [];
  let lastSubmittedDate: string | null = null;

  for (let e = startE; e <= endE && windowDays < MAX_WINDOW_DAYS; e += DAY_MS) {
    windowDays += 1;
    const s = byDay.get(e);
    if (s === 'submitted') {
      submittedDays += 1;
      lastSubmittedDate = toYmd(e);
    } else if (s === 'draft') {
      draftDays += 1; // started but not filed — tracked separately from a true gap
    } else {
      missingDates.push(toYmd(e)); // no report at all
    }
  }

  // Current streak: consecutive submitted days counting back from the window end.
  let currentStreak = 0;
  for (let e = endE; e >= startE; e -= DAY_MS) {
    if (byDay.get(e) === 'submitted') currentStreak += 1;
    else break;
  }

  const missingDays = windowDays - submittedDays - draftDays;

  return {
    windowStart: window.start,
    windowEnd: window.end,
    windowDays,
    submittedDays,
    draftDays,
    missingDays,
    missingDates: missingDates.reverse(), // newest first
    coverageRate: windowDays > 0 ? Math.round((submittedDays / windowDays) * 1000) / 10 : null,
    currentStreak,
    lastSubmittedDate,
  };
}
