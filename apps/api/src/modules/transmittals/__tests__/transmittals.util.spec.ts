import { describe, expect, it } from 'vitest';
import { transmittalAnalytics, type TransmittalRow } from '../transmittals.util';

const NOW = '2026-02-10';
function row(status: string, purpose = 'for_approval', issuedAt: string | null = null): TransmittalRow {
  return { status, purpose, issued_at: issuedAt };
}

describe('transmittalAnalytics', () => {
  it('returns zeroed buckets for no transmittals', () => {
    const a = transmittalAnalytics([], NOW);
    expect(a.total).toBe(0);
    expect(a.byStatus).toEqual({ draft: 0, issued: 0, acknowledged: 0 });
    expect(a.byPurpose).toEqual([]);
    expect(a.awaitingAck).toBe(0);
    expect(a.acknowledged).toBe(0);
    expect(a.staleAwaitingAck).toBe(0);
    expect(a.oldestAwaitingAckDays).toBe(0);
    expect(a.ackRate).toBeNull();
  });

  it('counts the status mix and totals every transmittal', () => {
    const a = transmittalAnalytics([
      row('draft'),
      row('issued', 'for_approval', '2026-02-09'),
      row('acknowledged'),
      row('acknowledged'),
    ], NOW);
    expect(a.total).toBe(4);
    expect(a.byStatus).toEqual({ draft: 1, issued: 1, acknowledged: 2 });
    expect(a.awaitingAck).toBe(1);
    expect(a.acknowledged).toBe(2);
  });

  it('computes the ack rate over everything that left the door (issued + acknowledged, not drafts)', () => {
    const a = transmittalAnalytics([
      row('draft'), // not counted in ack rate
      row('issued', 'for_approval', '2026-02-09'),
      row('acknowledged'),
      row('acknowledged'),
      row('acknowledged'),
    ], NOW);
    // 3 acknowledged of 4 that left the door = 75.0
    expect(a.ackRate).toBe(75);
  });

  it('ages the awaiting-ack queue at day granularity; issued today is not stale', () => {
    const a = transmittalAnalytics([
      row('issued', 'for_construction', '2026-02-10'), // 0 days — issued today
      row('issued', 'for_approval', '2026-02-05'), // 5 days
      row('issued', 'for_review', '2026-02-01'), // 9 days — stale (>=7)
    ], NOW, 7);
    expect(a.awaitingAck).toBe(3);
    expect(a.oldestAwaitingAckDays).toBe(9);
    expect(a.staleAwaitingAck).toBe(1); // only the 9-day-old one
  });

  it('acknowledged transmittals never count as stale even without an issued_at', () => {
    const a = transmittalAnalytics([
      row('acknowledged', 'for_approval', '2026-01-01'),
      row('acknowledged', 'for_approval', null),
    ], NOW, 7);
    expect(a.staleAwaitingAck).toBe(0);
    expect(a.awaitingAck).toBe(0);
    expect(a.acknowledged).toBe(2);
    expect(a.ackRate).toBe(100);
  });

  it('breaks the purpose mix down biggest-first, tie-broken by name, and falls back to "unknown"', () => {
    const a = transmittalAnalytics([
      row('draft', 'for_approval'),
      row('issued', 'for_approval', '2026-02-09'),
      row('draft', 'for_review'),
      row('draft', ''),
    ], NOW);
    expect(a.byPurpose).toEqual([
      { purpose: 'for_approval', count: 2 },
      { purpose: 'for_review', count: 1 },
      { purpose: 'unknown', count: 1 },
    ]);
  });

  it('ignores an unparseable issued_at for aging but still counts it awaiting', () => {
    const a = transmittalAnalytics([
      row('issued', 'for_approval', 'not-a-date'),
    ], NOW, 7);
    expect(a.awaitingAck).toBe(1);
    expect(a.staleAwaitingAck).toBe(0);
    expect(a.oldestAwaitingAckDays).toBe(0);
  });

  it('counts an unknown status in the total but not in the status mix', () => {
    const a = transmittalAnalytics([
      row('void' as string, 'for_record'),
      row('acknowledged'),
    ], NOW);
    expect(a.total).toBe(2);
    expect(a.byStatus).toEqual({ draft: 0, issued: 0, acknowledged: 1 });
  });
});
