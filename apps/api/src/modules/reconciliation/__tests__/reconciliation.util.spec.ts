import { describe, expect, it } from 'vitest';
import { reconciliationAnalytics, type ReconciliationRow } from '../reconciliation.util';

function row(result: string, decision: string, orderedVariance: number | string = 0): ReconciliationRow {
  return { result, decision, ordered_variance: orderedVariance };
}

describe('reconciliationAnalytics', () => {
  it('returns zeroed buckets for no reconciliations', () => {
    const a = reconciliationAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byResult).toEqual({ matched: 0, over_ordered: 0, over_received: 0, under_billed: 0 });
    expect(a.byDecision).toEqual({ pending: 0, accepted: 0, disputed: 0 });
    expect(a.exceptions).toBe(0);
    expect(a.disputed).toBe(0);
    expect(a.overBilledExposure).toBe(0);
  });

  it('counts the result and decision mixes and totals every row', () => {
    const a = reconciliationAnalytics([
      row('matched', 'accepted'),
      row('over_ordered', 'disputed', 500),
      row('over_received', 'pending', 200),
      row('under_billed', 'accepted', -300),
    ]);
    expect(a.total).toBe(4);
    expect(a.byResult).toEqual({ matched: 1, over_ordered: 1, over_received: 1, under_billed: 1 });
    expect(a.byDecision).toEqual({ pending: 1, accepted: 2, disputed: 1 });
  });

  it('treats anything but a clean match as an exception', () => {
    const a = reconciliationAnalytics([
      row('matched', 'accepted'),
      row('matched', 'pending'),
      row('over_ordered', 'disputed', 100),
      row('over_received', 'pending', 50),
      row('under_billed', 'accepted', -10),
    ]);
    expect(a.exceptions).toBe(3); // the two matched are not exceptions
  });

  it('counts disputed decisions', () => {
    const a = reconciliationAnalytics([
      row('over_ordered', 'disputed', 100),
      row('over_received', 'disputed', 100),
      row('matched', 'accepted'),
    ]);
    expect(a.disputed).toBe(2);
  });

  it('sums only positive ordered variances into the over-billing exposure', () => {
    const a = reconciliationAnalytics([
      row('over_ordered', 'disputed', 1000),
      row('over_ordered', 'pending', 250.5),
      row('under_billed', 'accepted', -800), // negative — not exposure
      row('matched', 'accepted', 0),
    ]);
    expect(a.overBilledExposure).toBe(1250.5);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = reconciliationAnalytics([
      row('over_ordered', 'pending', '0.1'),
      row('over_ordered', 'pending', '0.2'),
    ]);
    expect(a.overBilledExposure).toBe(0.3);
  });

  it('counts an unknown result as an exception but not in the result mix', () => {
    const a = reconciliationAnalytics([
      row('weird' as string, 'pending', 10),
      row('matched', 'accepted'),
    ]);
    expect(a.total).toBe(2);
    expect(a.byResult).toEqual({ matched: 1, over_ordered: 0, over_received: 0, under_billed: 0 });
    expect(a.exceptions).toBe(1);
    expect(a.overBilledExposure).toBe(10);
  });
});
