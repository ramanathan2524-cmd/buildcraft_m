/**
 * Pure helpers for receipt (client-collection) analytics — of a project's
 * receipts against certified RA bills, how much cash has actually been
 * collected, how much is awaiting approval, and how the collected cash came in
 * (bank / cash / cheque / upi / card). No NestJS/DB so it unit-tests directly,
 * mirroring the other analytics utilities. This is the cash-collection side of
 * the revenue cycle, downstream of RA-bill certification: certified receivable
 * → receipts collected → still outstanding.
 *
 * A receipt has a status of draft | submitted | approved | rejected and an
 * amount and method. For reporting:
 *   • approved  = cash actually recognised as collected
 *   • submitted = amount awaiting approval (in the maker-checker pipeline)
 *   • draft     = amount still being prepared (pipeline)
 *   • rejected carries no value.
 * Only approved receipts count toward the method breakdown — unapproved cash is
 * not yet recognised.
 */

export interface ReceiptRow {
  status: string;
  amount: number | string;
  method: string;
}

export interface ReceiptStatusMix {
  draft: number;
  submitted: number;
  approved: number;
  rejected: number;
}

export interface ReceiptMethodRollup {
  method: string;
  amount: number; // approved amount collected via this method
  count: number; // approved receipts via this method
}

export interface ReceiptAnalytics {
  total: number;
  byStatus: ReceiptStatusMix;
  collected: number; // Σ approved amounts — cash recognised
  pendingApproval: number; // Σ submitted amounts — awaiting a checker
  draftValue: number; // Σ draft amounts — still being prepared
  byMethod: ReceiptMethodRollup[]; // approved cash by method, biggest first
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): ReceiptStatusMix {
  return { draft: 0, submitted: 0, approved: 0, rejected: 0 };
}

/**
 * Roll a project's receipts up into the status mix, the collected / pending /
 * draft value buckets, and the approved-cash-by-method breakdown. Unknown
 * statuses count toward the total but no value bucket. Decimal-safe; parses pg
 * numeric strings. Pure — unit-testable.
 */
export function receiptAnalytics(rows: ReceiptRow[]): ReceiptAnalytics {
  const byStatus = emptyStatus();
  const methodMap = new Map<string, { amount: number; count: number }>();
  let collected = 0;
  let pendingApproval = 0;
  let draftValue = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof ReceiptStatusMix] += 1;

    const amount = num(r.amount);
    if (r.status === 'approved') {
      collected += amount;
      const method = r.method || 'unknown';
      const m = methodMap.get(method) ?? { amount: 0, count: 0 };
      m.amount += amount;
      m.count += 1;
      methodMap.set(method, m);
    } else if (r.status === 'submitted') {
      pendingApproval += amount;
    } else if (r.status === 'draft') {
      draftValue += amount;
    }
  }

  const byMethod = [...methodMap.entries()]
    .map(([method, m]) => ({ method, amount: round2(m.amount), count: m.count }))
    .sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method));

  return {
    total: rows.length,
    byStatus,
    collected: round2(collected),
    pendingApproval: round2(pendingApproval),
    draftValue: round2(draftValue),
    byMethod,
  };
}
