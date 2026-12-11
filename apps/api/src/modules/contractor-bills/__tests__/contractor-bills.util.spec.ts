import { describe, expect, it } from 'vitest';
import { contractorBillAnalytics, type ContractorBillRow } from '../contractor-bills.util';

function row(status: string, gross: number | string, retention: number | string = 0, netPayable: number | string = gross): ContractorBillRow {
  return { status, gross_amount: gross, retention_amount: retention, net_payable: netPayable };
}

describe('contractorBillAnalytics', () => {
  it('returns zeroed buckets for no bills', () => {
    const a = contractorBillAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, certified: 0, rejected: 0 });
    expect(a.certifiedGross).toBe(0);
    expect(a.certifiedPayable).toBe(0);
    expect(a.retentionHeld).toBe(0);
    expect(a.submittedGross).toBe(0);
    expect(a.draftGross).toBe(0);
  });

  it('counts the status mix and totals every bill', () => {
    const a = contractorBillAnalytics([
      row('draft', 100),
      row('submitted', 200),
      row('certified', 300),
      row('certified', 400),
      row('rejected', 500),
    ]);
    expect(a.total).toBe(5);
    expect(a.byStatus).toEqual({ draft: 1, submitted: 1, certified: 2, rejected: 1 });
  });

  it('rolls certified gross, net payable and retention held; pipelines stay separate', () => {
    const a = contractorBillAnalytics([
      row('certified', 100000, 5000, 95000),
      row('certified', 50000, 2500, 47500),
      row('submitted', 30000, 1500, 28500),
      row('draft', 10000, 0, 10000),
      row('rejected', 99999, 9999, 90000), // carries no value
    ]);
    expect(a.certifiedGross).toBe(150000);
    expect(a.certifiedPayable).toBe(142500);
    expect(a.retentionHeld).toBe(7500);
    expect(a.submittedGross).toBe(30000);
    expect(a.draftGross).toBe(10000);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = contractorBillAnalytics([
      row('certified', '0.1', '0', '0.1'),
      row('certified', '0.2', '0', '0.2'),
    ]);
    expect(a.certifiedGross).toBe(0.3);
    expect(a.certifiedPayable).toBe(0.3);
  });

  it('ignores an unknown status in the value buckets but counts it in the total', () => {
    const a = contractorBillAnalytics([
      row('weird' as string, 1234, 100, 1000),
      row('certified', 500, 0, 500),
    ]);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, certified: 1, rejected: 0 });
    expect(a.certifiedGross).toBe(500);
    expect(a.draftGross).toBe(0);
  });
});
