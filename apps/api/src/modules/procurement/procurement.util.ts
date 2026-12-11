/**
 * Pure helpers for purchase-order spend analytics — the PO status mix and the
 * money committed, received, still outstanding and sitting in draft, plus a
 * per-vendor committed-spend breakdown. No NestJS/DB so it unit-tests directly,
 * mirroring the other analytics utilities.
 *
 * PO status machine (see the inventory migration): draft → issued → received,
 * or cancelled. For spend:
 *   • committed   = issued + received   (a real financial commitment to a vendor)
 *   • received    = received            (goods in, value realised)
 *   • outstanding = issued (not yet received) — committed money still in flight
 *   • draft       = draft               (pipeline, not yet committed)
 * Cancelled POs carry no spend. By construction committed = outstanding + received.
 */

export interface PoAnalyticsRow {
  status: string;
  total: number | string; // numeric(18,4) — may arrive as a string from pg
  vendor_id: string | null;
  vendor_name: string | null;
}

export interface PoStatusMix {
  draft: number;
  issued: number;
  received: number;
  cancelled: number;
}

export interface VendorSpend {
  vendorId: string | null;
  vendorName: string | null;
  committed: number; // issued + received spend with this vendor
  poCount: number; // committed POs (issued + received) with this vendor
}

export interface ProcurementAnalytics {
  totalPos: number;
  byStatus: PoStatusMix;
  committedSpend: number; // issued + received
  receivedValue: number; // received
  outstandingValue: number; // issued, not yet received
  draftValue: number; // draft pipeline
  byVendor: VendorSpend[]; // committed spend per vendor, biggest first
}

const COMMITTED = new Set(['issued', 'received']);

/** Decimal-safe rounding to 2 places (money). */
function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}

function emptyStatus(): PoStatusMix {
  return { draft: 0, issued: 0, received: 0, cancelled: 0 };
}

/**
 * Roll a project's (or org's) purchase orders up into the status mix, the spend
 * buckets and a per-vendor committed-spend breakdown. Unknown statuses count
 * toward the total but no bucket and no spend. Vendors are grouped by vendor_id
 * (null — no vendor — is its own group). Pure — unit-testable.
 */
export function procurementAnalytics(rows: PoAnalyticsRow[]): ProcurementAnalytics {
  const byStatus = emptyStatus();
  let receivedValue = 0;
  let outstandingValue = 0;
  let draftValue = 0;

  const vendors = new Map<string, VendorSpend>();

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof PoStatusMix] += 1;
    const total = num(r.total);

    if (r.status === 'received') receivedValue += total;
    else if (r.status === 'issued') outstandingValue += total;
    else if (r.status === 'draft') draftValue += total;

    if (COMMITTED.has(r.status)) {
      const key = r.vendor_id ?? '\u0000none';
      const existing = vendors.get(key);
      if (existing) {
        existing.committed += total;
        existing.poCount += 1;
      } else {
        vendors.set(key, {
          vendorId: r.vendor_id,
          vendorName: r.vendor_name,
          committed: total,
          poCount: 1,
        });
      }
    }
  }

  const byVendor = [...vendors.values()]
    .map((v) => ({ ...v, committed: round2(v.committed) }))
    .sort(
      (a, b) =>
        b.committed - a.committed ||
        b.poCount - a.poCount ||
        (a.vendorName ?? '').localeCompare(b.vendorName ?? ''),
    );

  return {
    totalPos: rows.length,
    byStatus,
    committedSpend: round2(receivedValue + outstandingValue),
    receivedValue: round2(receivedValue),
    outstandingValue: round2(outstandingValue),
    draftValue: round2(draftValue),
    byVendor,
  };
}
