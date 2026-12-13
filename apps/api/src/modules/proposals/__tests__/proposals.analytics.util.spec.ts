import { describe, expect, it } from 'vitest';
import { proposalPipelineAnalytics, type ProposalPipelineRow } from '../proposals.analytics.util';

const NOW = '2026-02-10';
function row(status: string, total: number | string = 0, validUntil: string | null = null): ProposalPipelineRow {
  return { status, total, valid_until: validUntil };
}

describe('proposalPipelineAnalytics', () => {
  it('returns zeroed buckets for no proposals', () => {
    const a = proposalPipelineAnalytics([], NOW);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, sent: 0, accepted: 0, rejected: 0, withdrawn: 0 });
    expect(a.openValue).toBe(0);
    expect(a.wonValue).toBe(0);
    expect(a.winRate).toBeNull();
    expect(a.expiredOpen).toBe(0);
  });

  it('counts the status mix and totals every proposal', () => {
    const a = proposalPipelineAnalytics([
      row('draft', 100), row('sent', 200), row('accepted', 300), row('rejected', 400), row('withdrawn', 500),
    ], NOW);
    expect(a.total).toBe(5);
    expect(a.byStatus).toEqual({ draft: 1, sent: 1, accepted: 1, rejected: 1, withdrawn: 1 });
  });

  it('sums open value from draft + sent and won value from accepted', () => {
    const a = proposalPipelineAnalytics([
      row('draft', 1000),
      row('sent', 2000),
      row('accepted', 5000),
      row('rejected', 9999), // neither open nor won
      row('withdrawn', 8888), // neither
    ], NOW);
    expect(a.openValue).toBe(3000);
    expect(a.wonValue).toBe(5000);
  });

  it('computes win rate over decided proposals, excluding withdrawn', () => {
    const a = proposalPipelineAnalytics([
      row('accepted', 100),
      row('accepted', 100),
      row('accepted', 100),
      row('rejected', 100),
      row('withdrawn', 100), // excluded from the rate
      row('sent', 100), // excluded (not decided)
    ], NOW);
    // 3 accepted of 4 decided = 75.0
    expect(a.winRate).toBe(75);
  });

  it('returns a null win rate while nothing is decided', () => {
    const a = proposalPipelineAnalytics([row('draft', 1), row('sent', 2), row('withdrawn', 3)], NOW);
    expect(a.winRate).toBeNull();
  });

  it('flags sent proposals past their validity as expired-open, day-granular', () => {
    const a = proposalPipelineAnalytics([
      row('sent', 100, '2026-02-20'), // future — ok
      row('sent', 100, '2026-02-10'), // today — not yet expired
      row('sent', 100, '2026-02-09'), // yesterday — expired
      row('sent', 100, null), // no validity — never expires
      row('accepted', 100, '2020-01-01'), // accepted, not in the open queue
    ], NOW);
    expect(a.expiredOpen).toBe(1);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = proposalPipelineAnalytics([row('accepted', '0.1'), row('accepted', '0.2')], NOW);
    expect(a.wonValue).toBe(0.3);
  });

  it('counts an unknown status in the total but not the status mix or value buckets', () => {
    const a = proposalPipelineAnalytics([row('expired' as string, 999), row('accepted', 100)], NOW);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, sent: 0, accepted: 1, rejected: 0, withdrawn: 0 });
    expect(a.wonValue).toBe(100);
    expect(a.openValue).toBe(0);
  });
});
