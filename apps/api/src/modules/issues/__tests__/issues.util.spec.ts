import { describe, it, expect } from 'vitest';
import { issueAnalytics, type IssueAnalyticsRow } from '../issues.util';

const NOW = '2026-03-31T12:00:00.000Z';
const row = (status: string, severity: string, created_at = NOW): IssueAnalyticsRow => ({ status, severity, created_at });

describe('issues.util — issueAnalytics', () => {
  it('counts the status / severity mix and the open / pending / closed split', () => {
    const a = issueAnalytics(
      [
        row('open', 'low'),
        row('in_progress', 'medium'),
        row('resolved', 'high'),
        row('verified', 'high'),
        row('closed', 'critical'),
      ],
      NOW,
    );
    expect(a.total).toBe(5);
    expect(a.open).toBe(2); // open + in_progress
    expect(a.pendingClosure).toBe(2); // resolved + verified
    expect(a.closed).toBe(1);
    expect(a.byStatus).toEqual({ open: 1, in_progress: 1, resolved: 1, verified: 1, closed: 1 });
    expect(a.bySeverity).toEqual({ low: 1, medium: 1, high: 2, critical: 1 });
  });

  it('flags open high/critical issues as the serious queue (closed/pending excluded)', () => {
    const a = issueAnalytics(
      [
        row('open', 'critical'), // ✓
        row('in_progress', 'high'), // ✓
        row('resolved', 'critical'), // pending, not open ✗
        row('closed', 'high'), // closed ✗
        row('open', 'medium'), // not serious ✗
      ],
      NOW,
    );
    expect(a.openSerious).toBe(2);
  });

  it('buckets the aging of OPEN issues by age in days', () => {
    const a = issueAnalytics(
      [
        row('open', 'low', '2026-03-28'), // 3 days → within7
        row('in_progress', 'low', '2026-03-10'), // 21 days → within30
        row('open', 'low', '2026-01-01'), // 89 days → over30
        row('resolved', 'low', '2025-06-01'), // pending — not aged
        row('closed', 'low', '2025-06-01'), // closed — not aged
      ],
      NOW,
    );
    expect(a.aging.within7).toBe(1);
    expect(a.aging.within30).toBe(1);
    expect(a.aging.over30).toBe(1);
    expect(a.aging.oldestDays).toBe(89);
    expect(a.aging.avgDays).toBe(Math.round(((3 + 21 + 89) / 3) * 10) / 10); // 37.7
  });

  it('age boundaries: 7 days is within7, 8 is within30, 30 is within30, 31 is over30', () => {
    const a = issueAnalytics(
      [
        row('open', 'low', '2026-03-24'), // 7 → within7
        row('open', 'low', '2026-03-23'), // 8 → within30
        row('open', 'low', '2026-03-01'), // 30 → within30
        row('open', 'low', '2026-02-28'), // 31 → over30
      ],
      NOW,
    );
    expect(a.aging.within7).toBe(1);
    expect(a.aging.within30).toBe(2);
    expect(a.aging.over30).toBe(1);
  });

  it('computes the closure rate as a 0–100 percent to 1dp', () => {
    const a = issueAnalytics([row('closed', 'low'), row('closed', 'low'), row('open', 'low')], NOW);
    expect(a.closureRate).toBe(66.7);
  });

  it('is empty-safe — zero counts, null aging / rate', () => {
    const a = issueAnalytics([], NOW);
    expect(a.total).toBe(0);
    expect(a.openSerious).toBe(0);
    expect(a.aging).toEqual({ within7: 0, within30: 0, over30: 0, oldestDays: null, avgDays: null });
    expect(a.closureRate).toBeNull();
  });

  it('counts an open issue with an unparseable created_at but gives it no age', () => {
    const a = issueAnalytics([row('open', 'high', 'not-a-date')], NOW);
    expect(a.open).toBe(1);
    expect(a.openSerious).toBe(1);
    expect(a.aging.within7 + a.aging.within30 + a.aging.over30).toBe(0);
    expect(a.aging.oldestDays).toBeNull();
    expect(a.aging.avgDays).toBeNull();
  });

  it('clamps a future-dated open issue to age 0 (within7)', () => {
    const a = issueAnalytics([row('open', 'low', '2026-12-01')], NOW);
    expect(a.aging.within7).toBe(1);
    expect(a.aging.oldestDays).toBe(0);
  });

  it('ignores unknown status/severity in buckets but still counts the total', () => {
    const a = issueAnalytics([row('archived', 'blocker')], NOW);
    expect(a.total).toBe(1);
    expect(a.byStatus).toEqual({ open: 0, in_progress: 0, resolved: 0, verified: 0, closed: 0 });
    expect(a.bySeverity).toEqual({ low: 0, medium: 0, high: 0, critical: 0 });
    expect(a.open).toBe(0);
  });
});
