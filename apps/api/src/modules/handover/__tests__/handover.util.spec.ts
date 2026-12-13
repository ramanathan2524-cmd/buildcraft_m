import { describe, expect, it } from 'vitest';
import { handoverAnalytics, type HandoverRow } from '../handover.util';

function row(status: string): HandoverRow {
  return { status };
}

describe('handoverAnalytics', () => {
  it('returns zeroed buckets for no packages', () => {
    const a = handoverAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, issued: 0, accepted: 0, rejected: 0 });
    expect(a.inPreparation).toBe(0);
    expect(a.awaitingAcceptance).toBe(0);
    expect(a.accepted).toBe(0);
    expect(a.rejected).toBe(0);
    expect(a.acceptanceRate).toBeNull();
  });

  it('counts the status mix and maps the queues', () => {
    const a = handoverAnalytics([
      row('draft'),
      row('draft'),
      row('issued'),
      row('accepted'),
      row('rejected'),
    ]);
    expect(a.total).toBe(5);
    expect(a.byStatus).toEqual({ draft: 2, issued: 1, accepted: 1, rejected: 1 });
    expect(a.inPreparation).toBe(2);
    expect(a.awaitingAcceptance).toBe(1);
    expect(a.accepted).toBe(1);
    expect(a.rejected).toBe(1);
  });

  it('computes acceptance rate over decided packages only (issued/draft excluded)', () => {
    const a = handoverAnalytics([
      row('draft'), // excluded
      row('issued'), // excluded
      row('accepted'),
      row('accepted'),
      row('accepted'),
      row('rejected'),
    ]);
    // 3 accepted of 4 decided = 75.0
    expect(a.acceptanceRate).toBe(75);
  });

  it('reports a 100% acceptance rate when nothing was rejected', () => {
    const a = handoverAnalytics([row('accepted'), row('accepted'), row('issued')]);
    expect(a.acceptanceRate).toBe(100);
  });

  it('returns a null acceptance rate while everything is still in preparation or issued', () => {
    const a = handoverAnalytics([row('draft'), row('issued'), row('issued')]);
    expect(a.acceptanceRate).toBeNull();
  });

  it('counts an unknown status in the total but not in the status mix', () => {
    const a = handoverAnalytics([row('void' as string), row('accepted')]);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, issued: 0, accepted: 1, rejected: 0 });
  });
});
