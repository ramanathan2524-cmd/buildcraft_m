import { describe, expect, it } from 'vitest';
import { estimateAnalytics, type EstimateRow } from '../estimates.util';

function row(status: string, total: number | string): EstimateRow {
  return { status, total };
}

describe('estimateAnalytics', () => {
  it('returns zeroed buckets for no estimates', () => {
    const a = estimateAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, approved: 0, rejected: 0 });
    expect(a.approvedValue).toBe(0);
    expect(a.submittedValue).toBe(0);
    expect(a.draftValue).toBe(0);
  });

  it('counts the status mix and totals every estimate', () => {
    const a = estimateAnalytics([
      row('draft', 100),
      row('submitted', 200),
      row('approved', 300),
      row('approved', 400),
      row('rejected', 500),
    ]);
    expect(a.total).toBe(5);
    expect(a.byStatus).toEqual({ draft: 1, submitted: 1, approved: 2, rejected: 1 });
  });

  it('buckets value by status; rejected carries nothing', () => {
    const a = estimateAnalytics([
      row('approved', 1000000),
      row('approved', 250000),
      row('submitted', 400000),
      row('draft', 75000),
      row('rejected', 9999999),
    ]);
    expect(a.approvedValue).toBe(1250000);
    expect(a.submittedValue).toBe(400000);
    expect(a.draftValue).toBe(75000);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = estimateAnalytics([
      row('approved', '0.1'),
      row('approved', '0.2'),
    ]);
    expect(a.approvedValue).toBe(0.3);
  });

  it('ignores an unknown status in the value buckets but counts it in the total', () => {
    const a = estimateAnalytics([
      row('weird' as string, 1234),
      row('approved', 500),
    ]);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, submitted: 0, approved: 1, rejected: 0 });
    expect(a.approvedValue).toBe(500);
    expect(a.draftValue).toBe(0);
  });
});
