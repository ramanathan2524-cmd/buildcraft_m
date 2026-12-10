import { describe, it, expect } from 'vitest';
import {
  buildNcrCloseWorklist,
  ncrCloseState,
  type NcrWorklistRow,
} from '../ncrs.util';

const NOW = '2026-01-10T12:00:00.000Z';
const day = (d: number) => {
  const base = Date.UTC(2026, 0, 10); // 2026-01-10
  return new Date(base + d * 86_400_000).toISOString().slice(0, 10);
};

describe('ncrs.util', () => {
  describe('ncrCloseState', () => {
    it('flags an active NCR past its due date as overdue with negative days', () => {
      const r = ncrCloseState({ status: 'open', due_date: day(-2) }, NOW);
      expect(r.state).toBe('overdue');
      expect(r.overdue).toBe(true);
      expect(r.daysRemaining).toBe(-2);
    });

    it('tracks in_progress NCRs too (still awaiting close-out)', () => {
      expect(ncrCloseState({ status: 'in_progress', due_date: day(-1) }, NOW).state).toBe('overdue');
    });

    it('treats an NCR due today (and within the window) as due_soon, not overdue', () => {
      expect(ncrCloseState({ status: 'open', due_date: day(0) }, NOW).state).toBe('due_soon');
      expect(ncrCloseState({ status: 'open', due_date: day(3) }, NOW).state).toBe('due_soon');
      expect(ncrCloseState({ status: 'open', due_date: day(3) }, NOW).overdue).toBe(false);
    });

    it('treats an NCR due beyond the window as on_track', () => {
      const r = ncrCloseState({ status: 'in_progress', due_date: day(10) }, NOW);
      expect(r.state).toBe('on_track');
      expect(r.daysRemaining).toBe(10);
    });

    it('reports no_due_date for an active NCR with no due date', () => {
      const r = ncrCloseState({ status: 'open', due_date: null }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });

    it('treats resolved / verified / closed NCRs as terminal (never overdue)', () => {
      for (const status of ['resolved', 'verified', 'closed']) {
        const r = ncrCloseState({ status, due_date: day(-9) }, NOW);
        expect(r.state).toBe('resolved');
        expect(r.overdue).toBe(false);
        expect(r.daysRemaining).toBeNull();
      }
    });

    it('respects a custom due-soon window', () => {
      expect(ncrCloseState({ status: 'open', due_date: day(5) }, NOW, 7).state).toBe('due_soon');
      expect(ncrCloseState({ status: 'open', due_date: day(5) }, NOW, 2).state).toBe('on_track');
    });

    it('is safe against an unparseable due date', () => {
      const r = ncrCloseState({ status: 'open', due_date: 'not-a-date' }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });
  });

  describe('buildNcrCloseWorklist', () => {
    const row = (
      over: Partial<NcrWorklistRow> & Pick<NcrWorklistRow, 'id' | 'number' | 'due_date'>,
    ): NcrWorklistRow => ({
      title: `title ${over.number}`,
      project_id: 'p1',
      severity: 'major',
      assignee_id: null,
      status: 'open',
      ...over,
    });

    const rows = [
      row({ id: 'n1', number: 'NCR-001', due_date: day(-1) }), // overdue 1
      row({ id: 'n2', number: 'NCR-002', due_date: day(-5) }), // overdue 5 (worst)
      row({ id: 'n3', number: 'NCR-003', due_date: day(2) }), // due_soon
      row({ id: 'n4', number: 'NCR-004', due_date: day(20) }), // on_track → excluded
      row({ id: 'n5', number: 'NCR-005', due_date: null }), // no due date → excluded
      row({ id: 'n6', number: 'NCR-006', due_date: day(-3), status: 'closed' }), // closed → excluded
    ];

    it('keeps only overdue/due-soon active NCRs, most-overdue first', () => {
      const w = buildNcrCloseWorklist(rows, NOW);
      expect(w.map((i) => i.id)).toEqual(['n2', 'n1', 'n3']);
      expect(w[0]).toMatchObject({ id: 'n2', state: 'overdue', daysRemaining: -5 });
      expect(w[2]).toMatchObject({ id: 'n3', state: 'due_soon', daysRemaining: 2 });
    });

    it('breaks ties on equal urgency by NCR number', () => {
      const tied = [
        row({ id: 'b', number: 'NCR-020', due_date: day(-2) }),
        row({ id: 'a', number: 'NCR-010', due_date: day(-2) }),
      ];
      expect(buildNcrCloseWorklist(tied, NOW).map((i) => i.number)).toEqual(['NCR-010', 'NCR-020']);
    });

    it('returns an empty worklist when nothing is at risk', () => {
      expect(buildNcrCloseWorklist([rows[3], rows[4], rows[5]], NOW)).toEqual([]);
    });
  });
});
