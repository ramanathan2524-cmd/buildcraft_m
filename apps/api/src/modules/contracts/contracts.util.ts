/**
 * Pure helpers for a contract-portfolio rollup — the status mix of a project's
 * contracts and the committed value on each side of the book: client contracts
 * (revenue in) vs subcontracts (cost out), each as original value plus approved
 * change orders, giving a revised value and the net position between them. No
 * NestJS/DB so it unit-tests directly, mirroring the other analytics utilities.
 *
 * A contract has a kind (client | subcontract), a status (draft | active |
 * closed | cancelled) and an original value; approved change orders adjust it.
 *   • revised value = original + approved change orders
 *   • cancelled contracts carry no value — excluded from the value rollups
 *     (but still counted in the status mix and the total).
 *   • netPosition = client revised − subcontract revised: the headroom between
 *     what the project can bill and what it has committed to pay out.
 * Change-order amounts may be negative (a de-scope), so values can move down.
 */

export interface ContractRow {
  kind: string;
  status: string;
  original_value: number | string;
  change_orders_approved: number | string; // sum of approved change orders for this contract
}

export interface ContractStatusMix {
  draft: number;
  active: number;
  closed: number;
  cancelled: number;
}

export interface KindRollup {
  count: number; // non-cancelled contracts of this kind
  original: number;
  changeOrders: number; // approved change-order value
  revised: number; // original + changeOrders
}

export interface ContractAnalytics {
  total: number;
  byStatus: ContractStatusMix;
  client: KindRollup; // revenue in
  subcontract: KindRollup; // cost out
  netPosition: number; // client.revised − subcontract.revised
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): ContractStatusMix {
  return { draft: 0, active: 0, closed: 0, cancelled: 0 };
}
function emptyKind(): KindRollup {
  return { count: 0, original: 0, changeOrders: 0, revised: 0 };
}

/**
 * Roll a project's contracts up into the status mix and the client vs
 * subcontract value rollups with the net position. Cancelled contracts are
 * excluded from the value rollups; unknown kinds/statuses are counted in the
 * total but contribute to no value bucket. Pure — unit-testable.
 */
export function contractAnalytics(rows: ContractRow[]): ContractAnalytics {
  const byStatus = emptyStatus();
  const client = emptyKind();
  const subcontract = emptyKind();

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof ContractStatusMix] += 1;
    if (r.status === 'cancelled') continue;

    const bucket = r.kind === 'client' ? client : r.kind === 'subcontract' ? subcontract : null;
    if (!bucket) continue;

    const original = num(r.original_value);
    const co = num(r.change_orders_approved);
    bucket.count += 1;
    bucket.original += original;
    bucket.changeOrders += co;
    bucket.revised += original + co;
  }

  for (const b of [client, subcontract]) {
    b.original = round2(b.original);
    b.changeOrders = round2(b.changeOrders);
    b.revised = round2(b.revised);
  }

  return {
    total: rows.length,
    byStatus,
    client,
    subcontract,
    netPosition: round2(client.revised - subcontract.revised),
  };
}
