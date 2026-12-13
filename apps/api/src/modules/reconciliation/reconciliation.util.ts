/**
 * Pure helpers for invoice-reconciliation (three-way-match) analytics — of a
 * project's reconciled vendor invoices, how many matched cleanly versus raised
 * an exception (billed beyond what was ordered or received, or under-billed),
 * how many the reviewer accepted versus disputed, and the total over-billing
 * exposure. No NestJS/DB so it unit-tests directly, mirroring the other
 * analytics utilities. This is an AP-control surface: an invoice billed beyond
 * its PO, or disputed and unresolved, is money at risk.
 *
 * Each stored reconciliation carries a `result` (matched | over_ordered |
 * over_received | under_billed), a `decision` (pending | accepted | disputed),
 * and the `ordered_variance` (invoiced − ordered; positive = billed beyond the
 * PO). For reporting:
 *   • exceptions = anything whose result is not a clean match
 *   • over-billing exposure = Σ of the positive ordered variances — the rupees
 *     invoiced beyond what was ever ordered.
 */

export interface ReconciliationRow {
  result: string;
  decision: string;
  ordered_variance: number | string;
}

export interface ReconciliationResultMix {
  matched: number;
  over_ordered: number;
  over_received: number;
  under_billed: number;
}

export interface ReconciliationDecisionMix {
  pending: number;
  accepted: number;
  disputed: number;
}

export interface ReconciliationAnalytics {
  total: number;
  byResult: ReconciliationResultMix;
  byDecision: ReconciliationDecisionMix;
  exceptions: number; // result is not 'matched'
  disputed: number; // decision is 'disputed'
  overBilledExposure: number; // Σ max(ordered_variance, 0)
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyResult(): ReconciliationResultMix {
  return { matched: 0, over_ordered: 0, over_received: 0, under_billed: 0 };
}
function emptyDecision(): ReconciliationDecisionMix {
  return { pending: 0, accepted: 0, disputed: 0 };
}

/**
 * Roll a project's invoice reconciliations up into the result mix, the decision
 * mix, the exception count, the disputed count and the over-billing exposure.
 * Unknown result/decision values count toward the total but no bucket; an
 * unknown result is still treated as an exception (it is not a clean match).
 * Decimal-safe; parses pg numeric strings. Pure — unit-testable.
 */
export function reconciliationAnalytics(rows: ReconciliationRow[]): ReconciliationAnalytics {
  const byResult = emptyResult();
  const byDecision = emptyDecision();
  let exceptions = 0;
  let disputed = 0;
  let overBilledExposure = 0;

  for (const r of rows) {
    if (r.result in byResult) byResult[r.result as keyof ReconciliationResultMix] += 1;
    if (r.decision in byDecision) byDecision[r.decision as keyof ReconciliationDecisionMix] += 1;

    if (r.result !== 'matched') exceptions += 1;
    if (r.decision === 'disputed') disputed += 1;

    const variance = num(r.ordered_variance);
    if (variance > 0) overBilledExposure += variance;
  }

  return {
    total: rows.length,
    byResult,
    byDecision,
    exceptions,
    disputed,
    overBilledExposure: round2(overBilledExposure),
  };
}
