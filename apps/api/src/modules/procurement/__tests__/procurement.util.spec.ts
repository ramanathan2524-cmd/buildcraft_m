import { describe, it, expect } from 'vitest';
import { procurementAnalytics, type PoAnalyticsRow } from '../procurement.util';

const po = (status: string, total: number | string, vendor_id: string | null = null, vendor_name: string | null = null): PoAnalyticsRow =>
  ({ status, total, vendor_id, vendor_name });

describe('procurement.util — procurementAnalytics', () => {
  it('counts the status mix and splits the spend buckets', () => {
    const a = procurementAnalytics([
      po('draft', 1000),
      po('issued', 2000),
      po('received', 3000),
      po('cancelled', 9999),
    ]);
    expect(a.totalPos).toBe(4);
    expect(a.byStatus).toEqual({ draft: 1, issued: 1, received: 1, cancelled: 1 });
    expect(a.draftValue).toBe(1000);
    expect(a.outstandingValue).toBe(2000);
    expect(a.receivedValue).toBe(3000);
    expect(a.committedSpend).toBe(5000); // issued + received
  });

  it('upholds committed = outstanding + received and excludes draft/cancelled', () => {
    const a = procurementAnalytics([po('issued', 1500.25), po('received', 2499.75), po('draft', 500), po('cancelled', 5000)]);
    expect(a.committedSpend).toBe(round(a.outstandingValue + a.receivedValue));
    expect(a.committedSpend).toBe(4000);
  });

  it('parses string totals (pg numeric) decimal-safely', () => {
    const a = procurementAnalytics([po('received', '0.1'), po('received', '0.2')]);
    expect(a.receivedValue).toBe(0.3); // not 0.30000000000000004
    expect(a.committedSpend).toBe(0.3);
  });

  it('groups committed spend per vendor, biggest first', () => {
    const a = procurementAnalytics([
      po('issued', 1000, 'v1', 'Acme Steel'),
      po('received', 4000, 'v2', 'Bolt Co'),
      po('received', 500, 'v1', 'Acme Steel'),
      po('draft', 9999, 'v1', 'Acme Steel'), // draft — excluded from vendor spend
      po('cancelled', 5000, 'v2', 'Bolt Co'), // cancelled — excluded
    ]);
    expect(a.byVendor).toEqual([
      { vendorId: 'v2', vendorName: 'Bolt Co', committed: 4000, poCount: 1 },
      { vendorId: 'v1', vendorName: 'Acme Steel', committed: 1500, poCount: 2 },
    ]);
  });

  it('groups vendor-less committed POs under a single null-vendor bucket', () => {
    const a = procurementAnalytics([po('issued', 100, null, null), po('received', 200, null, null)]);
    expect(a.byVendor).toHaveLength(1);
    expect(a.byVendor[0].vendorId).toBeNull();
    expect(a.byVendor[0].committed).toBe(300);
    expect(a.byVendor[0].poCount).toBe(2);
  });

  it('is empty-safe and ignores unknown statuses', () => {
    expect(procurementAnalytics([])).toEqual({
      totalPos: 0,
      byStatus: { draft: 0, issued: 0, received: 0, cancelled: 0 },
      committedSpend: 0,
      receivedValue: 0,
      outstandingValue: 0,
      draftValue: 0,
      byVendor: [],
    });
    const unknown = procurementAnalytics([po('archived', 1234, 'v1', 'X')]);
    expect(unknown.totalPos).toBe(1);
    expect(unknown.committedSpend).toBe(0);
    expect(unknown.byVendor).toEqual([]);
  });

  it('treats an unparseable total as zero', () => {
    const a = procurementAnalytics([po('received', 'not-a-number'), po('received', 50)]);
    expect(a.receivedValue).toBe(50);
  });
});

function round(x: number) {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
