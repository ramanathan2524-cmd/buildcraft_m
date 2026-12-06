import { describe, it, expect } from 'vitest';
import {
  buildRfiResponseWorklist,
  rfiResponseState,
  type RfiWorklistRow,
} from '../rfis.util';

const NOW = '2026-01-10T12:00:00.000Z';
const day = (d: number) => {
  const base = Date.UTC(2026, 0, 10); // 2026-01-10
  return new Date(base + d * 86_400_000).toISOString().slice(0, 10);
};

describe('rfis.util', () => {
  describe('rfiResponseState', () => {
    it('flags an open RFI past its due date as overdue with negative days', () => {
      const r = rfiResponseState({ status: 'open', due_date: day(-2), answered_at: null }, NOW);
      expect(r.state).toBe('overdue');
      expect(r.overdue).toBe(true);
      expect(r.daysRemaining).toBe(-2);
    });

    it('treats an RFI due today (and within the window) as due_soon, not overdue', () => {
      expect(rfiResponseState({ status: 'open', due_date: day(0), answered_at: null }, NOW).state).toBe('due_soon');
      expect(rfiResponseState({ status: 'open', due_date: day(3), answered_at: null }, NOW).state).toBe('due_soon');
      expect(rfiResponseState({ status: 'open', due_date: day(3), answered_at: null }, NOW).overdue).toBe(false);
    });

    it('treats an RFI due beyond the window as on_track', () => {
      const r = rfiResponseState({ status: 'open', due_date: day(10), answered_at: null }, NOW);
      expect(r.state).toBe('on_track');
      expect(r.daysRemaining).toBe(10);
    });

    it('reports no_due_date for an open RFI with no due date', () => {
      const r = rfiResponseState({ status: 'open', due_date: null, answered_at: null }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });

    it('marks answered RFIs terminal and records whether they were answered late', () => {
      const onTime = rfiResponseState({ status: 'answered', due_date: day(5), answered_at: day(3) + 'T09:00:00Z' }, NOW);
      expect(onTime.state).toBe('answered');
      expect(onTime.overdue).toBe(false);
      expect(onTime.answeredLate).toBe(false);

      const late = rfiResponseState({ status: 'answered', due_date: day(2), answered_at: day(5) + 'T09:00:00Z' }, NOW);
      expect(late.answeredLate).toBe(true);

      const noDue = rfiResponseState({ status: 'answered', due_date: null, answered_at: day(1) + 'T09:00:00Z' }, NOW);
      expect(noDue.answeredLate).toBeNull();
    });

    it('treats closed RFIs as terminal (never overdue)', () => {
      const r = rfiResponseState({ status: 'closed', due_date: day(-9), answered_at: null }, NOW);
      expect(r.state).toBe('closed');
      expect(r.overdue).toBe(false);
    });

    it('respects a custom due-soon window', () => {
      expect(rfiResponseState({ status: 'open', due_date: day(5), answered_at: null }, NOW, 7).state).toBe('due_soon');
      expect(rfiResponseState({ status: 'open', due_date: day(5), answered_at: null }, NOW, 2).state).toBe('on_track');
    });

    it('is safe against an unparseable due date', () => {
      const r = rfiResponseState({ status: 'open', due_date: 'not-a-date', answered_at: null }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });
  });

  describe('buildRfiResponseWorklist', () => {
    const row = (over: Partial<RfiWorklistRow> & Pick<RfiWorklistRow, 'id' | 'number' | 'due_date'>): RfiWorklistRow => ({
      subject: `subject ${over.number}`,
      project_id: 'p1',
      priority: 'medium',
      assignee_id: null,
      status: 'open',
      answered_at: null,
      ...over,
    });

    const rows = [
      row({ id: 'r1', number: 'RFI-001', due_date: day(-1) }), // overdue 1
      row({ id: 'r2', number: 'RFI-002', due_date: day(-5) }), // overdue 5 (worst)
      row({ id: 'r3', number: 'RFI-003', due_date: day(2) }), // due_soon
      row({ id: 'r4', number: 'RFI-004', due_date: day(20) }), // on_track → excluded
      row({ id: 'r5', number: 'RFI-005', due_date: null }), // no due date → excluded
      row({ id: 'r6', number: 'RFI-006', due_date: day(-3), status: 'answered' }), // answered → excluded
    ];

    it('keeps only overdue/due-soon open RFIs, most-overdue first', () => {
      const w = buildRfiResponseWorklist(rows, NOW);
      expect(w.map((i) => i.id)).toEqual(['r2', 'r1', 'r3']);
      expect(w[0]).toMatchObject({ id: 'r2', state: 'overdue', daysRemaining: -5 });
      expect(w[2]).toMatchObject({ id: 'r3', state: 'due_soon', daysRemaining: 2 });
    });

    it('returns an empty worklist when nothing is at risk', () => {
      expect(buildRfiResponseWorklist([rows[3], rows[4], rows[5]], NOW)).toEqual([]);
    });
  });
});
