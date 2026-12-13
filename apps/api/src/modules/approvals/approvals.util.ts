/**
 * Pure helpers for approval-workflow analytics — across an organisation's
 * approval requests (generic maker-checker workflows over any resource), how
 * many are still pending a decision, how many were approved or rejected, the
 * monetary value sitting in the pending queue, and a per-workflow breakdown of
 * where the backlog is. No NestJS/DB so it unit-tests directly, mirroring the
 * other analytics utilities. This is a cross-cutting governance surface: a
 * large or stale pending queue is a bottleneck.
 *
 * A request has a state of pending | approved | rejected, an optional amount,
 * and the workflow it belongs to. For reporting the pending value sums the
 * amounts of pending requests only (requests without an amount contribute 0).
 */

export interface ApprovalRow {
  state: string;
  amount: number | string | null;
  workflow_key: string;
}

export interface ApprovalStateMix {
  pending: number;
  approved: number;
  rejected: number;
}

export interface ApprovalWorkflowRollup {
  workflow_key: string;
  pending: number;
  total: number;
}

export interface ApprovalAnalytics {
  total: number;
  byState: ApprovalStateMix;
  pendingValue: number; // Σ amount over pending requests
  byWorkflow: ApprovalWorkflowRollup[]; // most pending first
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string | null): number {
  if (v === null) return 0;
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyState(): ApprovalStateMix {
  return { pending: 0, approved: 0, rejected: 0 };
}

/**
 * Roll an org's approval requests up into the state mix, the pending-queue
 * value and a per-workflow breakdown (most pending first, tie-broken by total
 * then key). Unknown states count toward the total but no state bucket.
 * Decimal-safe; parses pg numeric strings. Pure — unit-testable.
 */
export function approvalAnalytics(rows: ApprovalRow[]): ApprovalAnalytics {
  const byState = emptyState();
  const wf = new Map<string, { pending: number; total: number }>();
  let pendingValue = 0;

  for (const r of rows) {
    if (r.state in byState) byState[r.state as keyof ApprovalStateMix] += 1;

    const key = r.workflow_key || 'unknown';
    const entry = wf.get(key) ?? { pending: 0, total: 0 };
    entry.total += 1;
    if (r.state === 'pending') {
      entry.pending += 1;
      pendingValue += num(r.amount);
    }
    wf.set(key, entry);
  }

  const byWorkflow = [...wf.entries()]
    .map(([workflow_key, v]) => ({ workflow_key, pending: v.pending, total: v.total }))
    .sort((a, b) => b.pending - a.pending || b.total - a.total || a.workflow_key.localeCompare(b.workflow_key));

  return {
    total: rows.length,
    byState,
    pendingValue: round2(pendingValue),
    byWorkflow,
  };
}
