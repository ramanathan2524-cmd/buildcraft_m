import { describe, it, expect } from 'vitest';
import {
  buildSubmittalReviewWorklist,
  submittalReviewState,
  type SubmittalWorklistRow,
} from '../submittals.util';

const NOW = '2026-01-10T12:00:00.000Z';
const day = (d: number) => {
  const base = Date.UTC(2026, 0, 10); // 2026-01-10
  return new Date(base + d * 86_400_000).toISOString().slice(0, 10);
};

describe('submittals.util', () => {
  describe('submittalReviewState', () => {
    it('flags an open submittal past its required_by as overdue with negative days', () => {
      const r = submittalReviewState({ status: 'open', required_by: day(-2) }, NOW);
      expect(r.state).toBe('overdue');
      expect(r.overdue).toBe(true);
      expect(r.daysRemaining).toBe(-2);
    });

    it('treats a submittal due today (and within the window) as due_soon, not overdue', () => {
      expect(submittalReviewState({ status: 'open', required_by: day(0) }, NOW).state).toBe('due_soon');
      expect(submittalReviewState({ status: 'open', required_by: day(3) }, NOW).state).toBe('due_soon');
      expect(submittalReviewState({ status: 'open', required_by: day(3) }, NOW).overdue).toBe(false);
    });

    it('treats a submittal due beyond the window as on_track', () => {
      const r = submittalReviewState({ status: 'open', required_by: day(10) }, NOW);
      expect(r.state).toBe('on_track');
      expect(r.daysRemaining).toBe(10);
    });

    it('reports no_due_date for an open submittal with no required_by', () => {
      const r = submittalReviewState({ status: 'open', required_by: null }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });

    it('treats closed submittals as terminal (never overdue)', () => {
      const r = submittalReviewState({ status: 'closed', required_by: day(-9) }, NOW);
      expect(r.state).toBe('closed');
      expect(r.overdue).toBe(false);
      expect(r.daysRemaining).toBeNull();
    });

    it('respects a custom due-soon window', () => {
      expect(submittalReviewState({ status: 'open', required_by: day(5) }, NOW, 7).state).toBe('due_soon');
      expect(submittalReviewState({ status: 'open', required_by: day(5) }, NOW, 2).state).toBe('on_track');
    });

    it('is safe against an unparseable required_by', () => {
      const r = submittalReviewState({ status: 'open', required_by: 'not-a-date' }, NOW);
      expect(r.state).toBe('no_due_date');
      expect(r.daysRemaining).toBeNull();
    });
  });

  describe('buildSubmittalReviewWorklist', () => {
    const row = (
      over: Partial<SubmittalWorklistRow> & Pick<SubmittalWorklistRow, 'id' | 'number' | 'required_by'>,
    ): SubmittalWorklistRow => ({
      title: `title ${over.number}`,
      project_id: 'p1',
      submittal_type: 'shop_drawing',
      ball_in_court: null,
      status: 'open',
      ...over,
    });

    const rows = [
      row({ id: 's1', number: 'SUB-001', required_by: day(-1) }), // overdue 1
      row({ id: 's2', number: 'SUB-002', required_by: day(-5) }), // overdue 5 (worst)
      row({ id: 's3', number: 'SUB-003', required_by: day(2) }), // due_soon
      row({ id: 's4', number: 'SUB-004', required_by: day(20) }), // on_track → excluded
      row({ id: 's5', number: 'SUB-005', required_by: null }), // no required_by → excluded
      row({ id: 's6', number: 'SUB-006', required_by: day(-3), status: 'closed' }), // closed → excluded
    ];

    it('keeps only overdue/due-soon open submittals, most-overdue first', () => {
      const w = buildSubmittalReviewWorklist(rows, NOW);
      expect(w.map((i) => i.id)).toEqual(['s2', 's1', 's3']);
      expect(w[0]).toMatchObject({ id: 's2', state: 'overdue', daysRemaining: -5 });
      expect(w[2]).toMatchObject({ id: 's3', state: 'due_soon', daysRemaining: 2 });
    });

    it('breaks ties on equal urgency by submittal number', () => {
      const tied = [
        row({ id: 'b', number: 'SUB-020', required_by: day(-2) }),
        row({ id: 'a', number: 'SUB-010', required_by: day(-2) }),
      ];
      expect(buildSubmittalReviewWorklist(tied, NOW).map((i) => i.number)).toEqual(['SUB-010', 'SUB-020']);
    });

    it('returns an empty worklist when nothing is at risk', () => {
      expect(buildSubmittalReviewWorklist([rows[3], rows[4], rows[5]], NOW)).toEqual([]);
    });
  });
});
