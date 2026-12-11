import { describe, expect, it } from 'vitest';
import { rfqAnalytics, type RfqRow } from '../rfqs.util';

const NOW = '2026-02-10';
function row(
  status: string,
  opts: { due?: string | null; invited?: number; quoted?: number; awardedTotal?: number | null } = {},
): RfqRow {
  return {
    status,
    due_date: opts.due ?? null,
    invited: opts.invited ?? 0,
    quoted: opts.quoted ?? 0,
    awarded_total: opts.awardedTotal ?? null,
  };
}

describe('rfqAnalytics', () => {
  it('returns zeroed buckets for no RFQs', () => {
    const a = rfqAnalytics([], NOW);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, sent: 0, awarded: 0, cancelled: 0 });
    expect(a.open).toBe(0);
    expect(a.overdue).toBe(0);
    expect(a.awardedValue).toBe(0);
    expect(a.invitedTotal).toBe(0);
    expect(a.quotedTotal).toBe(0);
    expect(a.responseRate).toBeNull();
  });

  it('counts the status mix and totals every RFQ', () => {
    const a = rfqAnalytics([
      row('draft'),
      row('sent', { due: '2026-02-20', invited: 3, quoted: 1 }),
      row('awarded', { invited: 3, quoted: 3, awardedTotal: 50000 }),
      row('cancelled'),
    ], NOW);
    expect(a.total).toBe(4);
    expect(a.byStatus).toEqual({ draft: 1, sent: 1, awarded: 1, cancelled: 1 });
  });

  it('counts the open (sent) queue and flags overdue past the due date, day-granular', () => {
    const a = rfqAnalytics([
      row('sent', { due: '2026-02-20' }), // future — not overdue
      row('sent', { due: '2026-02-10' }), // due today — not overdue
      row('sent', { due: '2026-02-09' }), // yesterday — overdue
      row('sent', { due: null }), // no due date — never overdue
      row('awarded', { due: '2026-01-01' }), // awarded, not in the open queue
    ], NOW);
    expect(a.open).toBe(4);
    expect(a.overdue).toBe(1);
  });

  it('rolls awarded value only from awarded RFQs', () => {
    const a = rfqAnalytics([
      row('awarded', { awardedTotal: 120000 }),
      row('awarded', { awardedTotal: 80000 }),
      row('sent', { due: '2026-03-01' }),
      row('cancelled', { awardedTotal: 999999 as unknown as number }), // not awarded → ignored
    ], NOW);
    expect(a.awardedValue).toBe(200000);
  });

  it('measures response rate over sent+awarded only, so drafts do not dilute it', () => {
    const a = rfqAnalytics([
      row('draft', { invited: 10, quoted: 0 }), // excluded
      row('sent', { invited: 4, quoted: 1 }),
      row('awarded', { invited: 4, quoted: 3 }),
    ], NOW);
    expect(a.invitedTotal).toBe(8);
    expect(a.quotedTotal).toBe(4);
    expect(a.responseRate).toBe(50);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = rfqAnalytics([
      row('awarded', { awardedTotal: '0.1' as unknown as number }),
      row('awarded', { awardedTotal: '0.2' as unknown as number }),
      row('sent', { invited: '3' as unknown as number, quoted: '2' as unknown as number, due: '2026-03-01' }),
    ], NOW);
    expect(a.awardedValue).toBe(0.3);
    expect(a.invitedTotal).toBe(3);
    expect(a.quotedTotal).toBe(2);
  });

  it('counts an unknown status in the total but not in the status mix or queues', () => {
    const a = rfqAnalytics([
      row('weird' as string, { invited: 5, quoted: 5 }),
      row('awarded', { awardedTotal: 100 }),
    ], NOW);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, sent: 0, awarded: 1, cancelled: 0 });
    expect(a.invitedTotal).toBe(0); // the unknown-status row is ignored for response rate
    expect(a.awardedValue).toBe(100);
  });
});
