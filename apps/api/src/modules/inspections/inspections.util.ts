/**
 * Pure helpers for inspection quality analytics — pass rate, first-pass yield,
 * re-inspection rate and the status mix, overall and per template. No NestJS/DB
 * so they unit-test directly, mirroring the support-ticket / CRM analytics.
 *
 * Status machine: draft → submitted → passed | failed; a failed inspection can
 * spawn a re-inspection (a new row whose `parent_inspection_id` points at it)
 * and is then marked `reinspect`. So:
 *   • open      = draft + submitted (still in flight)
 *   • decided   = passed + failed + reinspect (a terminal outcome reached)
 *   • "original" = parent_inspection_id is null; a re-inspection has a parent.
 * First-pass yield is judged over ORIGINAL inspections only (did the work pass
 * the first time it was inspected), so re-inspections don't double-count.
 */

export interface InspectionAnalyticsRow {
  status: string;
  template_id: string | null;
  parent_inspection_id: string | null;
}

export interface InspectionStatusMix {
  draft: number;
  submitted: number;
  passed: number;
  failed: number;
  reinspect: number;
}

export interface InspectionStats {
  total: number;
  open: number; // draft + submitted
  decided: number; // passed + failed + reinspect
  byStatus: InspectionStatusMix;
  /** passed / decided, as a 0–100 percent to 1dp; null when nothing is decided. */
  passRate: number | null;
  /** Of decided ORIGINAL inspections, the share that passed first time; null when none. */
  firstPassRate: number | null;
  /** Re-inspections raised per decided original, as a 0–100 percent; null when none. */
  reinspectionRate: number | null;
}

export interface InspectionTemplateStats extends InspectionStats {
  templateId: string | null;
}

export interface InspectionAnalytics {
  overall: InspectionStats;
  byTemplate: InspectionTemplateStats[];
}

const DECIDED = new Set(['passed', 'failed', 'reinspect']);
const OPEN = new Set(['draft', 'submitted']);

/** n/d as a 0–100 percent to one decimal; null when the denominator is non-positive. */
function pct(n: number, d: number): number | null {
  if (d <= 0) return null;
  return Math.round((n / d) * 1000) / 10;
}

function emptyMix(): InspectionStatusMix {
  return { draft: 0, submitted: 0, passed: 0, failed: 0, reinspect: 0 };
}

/** Core stats over one set of inspection rows. */
function statsFor(rows: InspectionAnalyticsRow[]): InspectionStats {
  const byStatus = emptyMix();
  let open = 0;
  let decided = 0;
  // First-pass yield denominators count originals only.
  let originalsDecided = 0;
  let originalsPassed = 0;
  let reinspections = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof InspectionStatusMix] += 1;
    if (OPEN.has(r.status)) open += 1;
    const isDecided = DECIDED.has(r.status);
    if (isDecided) decided += 1;

    const isOriginal = !r.parent_inspection_id;
    if (!isOriginal) reinspections += 1;
    if (isOriginal && isDecided) {
      originalsDecided += 1;
      if (r.status === 'passed') originalsPassed += 1;
    }
  }

  return {
    total: rows.length,
    open,
    decided,
    byStatus,
    passRate: pct(byStatus.passed, decided),
    firstPassRate: pct(originalsPassed, originalsDecided),
    reinspectionRate: pct(reinspections, originalsDecided),
  };
}

/**
 * Overall inspection quality plus a per-template breakdown (most-inspections
 * first, then template id for a stable order). Pure — unit-tests directly.
 */
export function inspectionAnalytics(rows: InspectionAnalyticsRow[]): InspectionAnalytics {
  const groups = new Map<string, InspectionAnalyticsRow[]>();
  for (const r of rows) {
    const key = r.template_id ?? '';
    const bucket = groups.get(key);
    if (bucket) bucket.push(r);
    else groups.set(key, [r]);
  }

  const byTemplate: InspectionTemplateStats[] = [];
  for (const [key, bucket] of groups) {
    byTemplate.push({ templateId: key === '' ? null : key, ...statsFor(bucket) });
  }
  byTemplate.sort(
    (a, b) => b.total - a.total || (a.templateId ?? '').localeCompare(b.templateId ?? ''),
  );

  return { overall: statsFor(rows), byTemplate };
}
