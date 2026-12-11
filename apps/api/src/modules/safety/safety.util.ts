/**
 * Pure helpers for site-safety analytics — the type / severity / status mix of
 * reported events, plus a few leading and lagging indicators the construction
 * industry tracks. No NestJS/DB so they unit-test directly, mirroring the
 * inspection-quality and CRM analytics.
 *
 * Vocabulary (see the safety DTO + service):
 *   • type     = incident | near_miss | hazard
 *   • severity = low | medium | high | critical
 *   • status   = reported | investigating | actioned | closed
 * An event is OPEN while reported/investigating/actioned and CLOSED once closed.
 * "Serious" means high- or critical-severity; an open serious event is the work
 * queue that needs attention. The near-miss ratio is a leading indicator:
 * near misses as a share of actual-event reports (incidents + near misses),
 * so hazards — which describe a condition, not an event — are excluded from it.
 */

export interface SafetyAnalyticsRow {
  type: string;
  severity: string;
  status: string;
}

export interface SafetyTypeMix {
  incident: number;
  near_miss: number;
  hazard: number;
}

export interface SafetySeverityMix {
  low: number;
  medium: number;
  high: number;
  critical: number;
}

export interface SafetyStatusMix {
  reported: number;
  investigating: number;
  actioned: number;
  closed: number;
}

export interface SafetyAnalytics {
  total: number;
  open: number; // reported + investigating + actioned
  closed: number;
  /** Open events at high or critical severity — the attention queue. */
  openSerious: number;
  byType: SafetyTypeMix;
  bySeverity: SafetySeverityMix;
  byStatus: SafetyStatusMix;
  /** closed / total, as a 0–100 percent to 1dp; null when there are no events. */
  closureRate: number | null;
  /** near_miss / (incident + near_miss), a leading indicator; null when none. */
  nearMissRatio: number | null;
}

const OPEN = new Set(['reported', 'investigating', 'actioned']);
const SERIOUS = new Set(['high', 'critical']);

/** n/d as a 0–100 percent to one decimal; null when the denominator is non-positive. */
function pct(n: number, d: number): number | null {
  if (d <= 0) return null;
  return Math.round((n / d) * 1000) / 10;
}

function emptyType(): SafetyTypeMix {
  return { incident: 0, near_miss: 0, hazard: 0 };
}
function emptySeverity(): SafetySeverityMix {
  return { low: 0, medium: 0, high: 0, critical: 0 };
}
function emptyStatus(): SafetyStatusMix {
  return { reported: 0, investigating: 0, actioned: 0, closed: 0 };
}

/**
 * Roll a set of safety-event rows up into the status/type/severity mix and the
 * closure + near-miss indicators. Unknown type/severity/status values are
 * counted toward the total but ignored by their buckets. Pure — unit-testable.
 */
export function safetyAnalytics(rows: SafetyAnalyticsRow[]): SafetyAnalytics {
  const byType = emptyType();
  const bySeverity = emptySeverity();
  const byStatus = emptyStatus();
  let open = 0;
  let closed = 0;
  let openSerious = 0;

  for (const r of rows) {
    if (r.type in byType) byType[r.type as keyof SafetyTypeMix] += 1;
    if (r.severity in bySeverity) bySeverity[r.severity as keyof SafetySeverityMix] += 1;
    if (r.status in byStatus) byStatus[r.status as keyof SafetyStatusMix] += 1;

    const isOpen = OPEN.has(r.status);
    if (isOpen) open += 1;
    if (r.status === 'closed') closed += 1;
    if (isOpen && SERIOUS.has(r.severity)) openSerious += 1;
  }

  const actualEvents = byType.incident + byType.near_miss;

  return {
    total: rows.length,
    open,
    closed,
    openSerious,
    byType,
    bySeverity,
    byStatus,
    closureRate: pct(closed, rows.length),
    nearMissRatio: pct(byType.near_miss, actualEvents),
  };
}
