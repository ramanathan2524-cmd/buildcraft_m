import { describe, expect, it } from 'vitest';
import { receiptAnalytics, type ReceiptRow } from '../receipts.util';

function row(status: string, amount: number | string, method = 'bank'): ReceiptRow {
  return { status, amount, method };
}

describe('receiptAnalytics', () => {
  it('returns zeroed buckets for no receipts', () => {
    const a = receiptAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, approved: 0, rejected: 0 });
    expect(a.collected).toBe(0);
    expect(a.pendingApproval).toBe(0);
    expect(a.draftValue).toBe(0);
    expect(a.byMethod).toEqual([]);
  });

  it('counts the status mix and totals every receipt', () => {
    const a = receiptAnalytics([
      row('draft', 100),
      row('submitted', 200),
      row('approved', 300),
      row('approved', 400),
      row('rejected', 500),
    ]);
    expect(a.total).toBe(5);
    expect(a.byStatus).toEqual({ draft: 1, submitted: 1, approved: 2, rejected: 1 });
  });

  it('collects only approved cash; submitted and draft feed their own pipelines', () => {
    const a = receiptAnalytics([
      row('approved', 1000),
      row('approved', 250.5),
      row('submitted', 400),
      row('draft', 75),
      row('rejected', 9999), // carries no value
    ]);
    expect(a.collected).toBe(1250.5);
    expect(a.pendingApproval).toBe(400);
    expect(a.draftValue).toBe(75);
  });

  it('breaks approved cash down by method, biggest first', () => {
    const a = receiptAnalytics([
      row('approved', 300, 'bank'),
      row('approved', 200, 'bank'),
      row('approved', 400, 'cheque'),
      row('approved', 50, 'upi'),
      row('submitted', 1000, 'bank'), // not approved → excluded from method mix
    ]);
    expect(a.byMethod).toEqual([
      { method: 'bank', amount: 500, count: 2 },
      { method: 'cheque', amount: 400, count: 1 },
      { method: 'upi', amount: 50, count: 1 },
    ]);
  });

  it('breaks ties between equal method totals by method name', () => {
    const a = receiptAnalytics([
      row('approved', 100, 'upi'),
      row('approved', 100, 'cash'),
      row('approved', 100, 'bank'),
    ]);
    expect(a.byMethod.map((m) => m.method)).toEqual(['bank', 'cash', 'upi']);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = receiptAnalytics([
      row('approved', '0.1', 'bank'),
      row('approved', '0.2', 'bank'),
    ]);
    expect(a.collected).toBe(0.3);
    expect(a.byMethod).toEqual([{ method: 'bank', amount: 0.3, count: 2 }]);
  });

  it('falls back to "unknown" for a blank method and ignores unknown statuses in buckets', () => {
    const a = receiptAnalytics([
      row('approved', 500, ''),
      row('weird' as string, 123, 'bank'),
    ]);
    expect(a.byMethod).toEqual([{ method: 'unknown', amount: 500, count: 1 }]);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, approved: 1, rejected: 0 });
    expect(a.collected).toBe(500);
  });
});
