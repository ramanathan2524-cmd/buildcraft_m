/**
 * Pure helpers for punch-list / issue analytics — the status & severity mix of a
 * project's issues, the serious-open queue, and an aging profile of the work
 * that is still open. No NestJS/DB so it unit-tests directly, mirroring the
 * safety and inspection analytics utilities.
 *
 * Status machine (see the issues DTO/service):
 *   open → in_progress → resolved → verified → closed
 * For reporting:
 *   • open           = open + in_progress   (work still needed)
 *   • pendingClosure = resolved + verified  (fixed, awaiting sign-off / closeout)
 *   • closed         = closed               (done)
 * "Serious" means high- or critical-severity; an open serious issue is the queue
 * that needs attention. Aging is measured over the OPEN issues only (how long
 * has unfinished work been sitting), day-granular from created_at to `nowIso`.
 */

export interface IssueAnalyticsRow {
  status: string;
  severity: string;
  created_at: string; // ISO timestamp (date part used) or YYYY-MM-DD
}

export interface IssueStatusMix {
  open: number;
  in_progress: number;
  resolved: number;
  verified: number;
  closed: number;
}

export interface IssueSeverityMix {
  low: number;
  medium: number;
  high: number;
  critical: number;
}

export interface IssueAging {
  within7: number; // age 0..7 days
  within30: number; // age 8..30 days
  over30: number; // age 31+ days
  oldestDays: number | null; // max age among open issues
  avgDays: number | null; // mean age among open issues, 1dp
}

export interface IssueAnalytics {
  total: number;
  open: number; // open + in_progress
  pendingClosure: number; // resolved + verified
  closed: number;
  openSerious: number; // open/in_progress AND high/critical
  byStatus: IssueStatusMix;
  bySeverity: IssueSeverityMix;
  aging: IssueAging;
  /** closed / total, as a 0–100 percent to 1dp; null when there are no issues. */
  closureRate: number | null;
}

const OPEN = new Set(['open', 'in_progress']);
const PENDING = new Set(['resolved', 'verified']);
const SERIOUS = new Set(['high', 'critical']);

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

function emptyStatus(): IssueStatusMix {
  return { open: 0, in_progress: 0, resolved: 0, verified: 0, closed: 0 };
}
function emptySeverity(): IssueSeverityMix {
  return { low: 0, medium: 0, high: 0, critical: 0 };
}

/**
 * Roll a project's issue rows up into the status/severity mix, the serious-open
 * queue, an aging profile of the open work, and the closure rate. Unknown
 * status/severity values count toward the total but no bucket. Issues with an
 * unparseable created_at are still counted but contribute no age. Pure.
 */
export function issueAnalytics(rows: IssueAnalyticsRow[], nowIso: string): IssueAnalytics {
  const byStatus = emptyStatus();
  const bySeverity = emptySeverity();
  let open = 0;
  let pendingClosure = 0;
  let closed = 0;
  let openSerious = 0;

  const nowE = dayEpoch(nowIso);
  const aging: IssueAging = { within7: 0, within30: 0, over30: 0, oldestDays: null, avgDays: null };
  let ageSum = 0;
  let ageCount = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof IssueStatusMix] += 1;
    if (r.severity in bySeverity) bySeverity[r.severity as keyof IssueSeverityMix] += 1;

    const isOpen = OPEN.has(r.status);
    if (isOpen) open += 1;
    if (PENDING.has(r.status)) pendingClosure += 1;
    if (r.status === 'closed') closed += 1;
    if (isOpen && SERIOUS.has(r.severity)) openSerious += 1;

    if (isOpen) {
      const createdE = dayEpoch(r.created_at);
      if (Number.isFinite(createdE) && Number.isFinite(nowE)) {
        const age = Math.max(0, Math.round((nowE - createdE) / DAY_MS));
        if (age <= 7) aging.within7 += 1;
        else if (age <= 30) aging.within30 += 1;
        else aging.over30 += 1;
        aging.oldestDays = aging.oldestDays == null ? age : Math.max(aging.oldestDays, age);
        ageSum += age;
        ageCount += 1;
      }
    }
  }

  if (ageCount > 0) aging.avgDays = Math.round((ageSum / ageCount) * 10) / 10;

  return {
    total: rows.length,
    open,
    pendingClosure,
    closed,
    openSerious,
    byStatus,
    bySeverity,
    aging,
    closureRate: pct(closed, rows.length),
  };
}
