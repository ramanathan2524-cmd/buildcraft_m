/**
 * Pure helpers for project budget-estimate analytics — of a project's cost
 * estimates (BOQ-style), how much budget has been approved (the committed
 * baseline), how much is pending approval, and how much is still in draft. No
 * NestJS/DB so it unit-tests directly, mirroring the other analytics utilities.
 * This is the up-front planning/budget side of the financial picture, before
 * procurement commitment and actual spend.
 *
 * An estimate has a status of draft | submitted | approved | rejected and a
 * total (Σ of its line amounts = quantity × rate). For reporting:
 *   • approved  = the committed budget baseline (approved estimates)
 *   • submitted = total awaiting approval (in the approval pipeline)
 *   • draft     = total still being prepared (pipeline)
 *   • rejected carries no value.
 */

export interface EstimateRow {
  status: string;
  total: number | string;
}

export interface EstimateStatusMix {
  draft: number;
  submitted: number;
  approved: number;
  rejected: number;
}

export interface EstimateAnalytics {
  total: number;
  byStatus: EstimateStatusMix;
  approvedValue: number; // committed budget baseline
  submittedValue: number; // pending approval
  draftValue: number; // still in draft
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): EstimateStatusMix {
  return { draft: 0, submitted: 0, approved: 0, rejected: 0 };
}

/**
 * Roll a project's estimates up into the status mix and the approved / submitted
 * / draft value buckets. Unknown statuses count toward the total but no value
 * bucket. Decimal-safe; parses pg numeric strings. Pure — unit-testable.
 */
export function estimateAnalytics(rows: EstimateRow[]): EstimateAnalytics {
  const byStatus = emptyStatus();
  let approvedValue = 0;
  let submittedValue = 0;
  let draftValue = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof EstimateStatusMix] += 1;

    const total = num(r.total);
    if (r.status === 'approved') approvedValue += total;
    else if (r.status === 'submitted') submittedValue += total;
    else if (r.status === 'draft') draftValue += total;
  }

  return {
    total: rows.length,
    byStatus,
    approvedValue: round2(approvedValue),
    submittedValue: round2(submittedValue),
    draftValue: round2(draftValue),
  };
}
