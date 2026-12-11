import { describe, it, expect } from 'vitest';
import { raBillAnalytics, type RaBillRow } from '../ra-bills.util';

const b = (
  status: string,
  gross_amount: number | string,
  retention_amount: number | string = 0,
  net_receivable: number | string = 0,
): RaBillRow => ({ status, gross_amount, retention_amount, net_receivable });

describe('ra-bills.util — raBillAnalytics', () => {
  it('counts the status mix across all bills', () => {
    const a = raBillAnalytics([b('draft', 100), b('submitted', 100), b('certified', 100), b('rejected', 100)]);
    expect(a.total).toBe(4);
    expect(a.byStatus).toEqual({ draft: 1, submitted: 1, certified: 1, rejected: 1 });
  });

  it('sums certified gross, net receivable and retention held over certified bills', () => {
    const a = raBillAnalytics([
      b('certified', 100000, 5000, 106200), // gross 100k, 5k retention, 106.2k receivable
      b('certified', 50000, 2500, 53100),
    ]);
    expect(a.certifiedGross).toBe(150000);
    expect(a.retentionHeld).toBe(7500);
    expect(a.certifiedReceivable).toBe(159300);
  });

  it('separates submitted (pending) and draft pipeline gross', () => {
    const a = raBillAnalytics([b('submitted', 40000), b('submitted', 10000), b('draft', 25000)]);
    expect(a.submittedGross).toBe(50000);
    expect(a.draftGross).toBe(25000);
    expect(a.certifiedGross).toBe(0);
  });

  it('rejected bills carry no value', () => {
    const a = raBillAnalytics([b('rejected', 99999, 5000, 99999)]);
    expect(a.certifiedGross).toBe(0);
    expect(a.submittedGross).toBe(0);
    expect(a.draftGross).toBe(0);
    expect(a.retentionHeld).toBe(0);
    expect(a.byStatus.rejected).toBe(1);
  });

  it('is decimal-safe and parses pg numeric strings', () => {
    const a = raBillAnalytics([b('certified', '0.1', '0', '0.2'), b('certified', '0.2', '0', '0.1')]);
    expect(a.certifiedGross).toBe(0.3);
    expect(a.certifiedReceivable).toBe(0.3);
  });

  it('is empty-safe', () => {
    const a = raBillAnalytics([]);
    expect(a).toEqual({
      total: 0,
      byStatus: { draft: 0, submitted: 0, certified: 0, rejected: 0 },
      certifiedGross: 0,
      certifiedReceivable: 0,
      retentionHeld: 0,
      submittedGross: 0,
      draftGross: 0,
    });
  });

  it('ignores unknown statuses for value but counts the total', () => {
    const a = raBillAnalytics([b('void', 12345, 500, 12000)]);
    expect(a.total).toBe(1);
    expect(a.certifiedGross).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, certified: 0, rejected: 0 });
  });
});
