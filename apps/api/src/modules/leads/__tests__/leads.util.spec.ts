import { describe, it, expect } from 'vitest';
import {
  canConvertFrom,
  followUpError,
  followUpState,
  isActiveLeadStage,
  isFollowUpDue,
  stageTransitionError,
  STAGE_PROBABILITY,
  summarizeLeadAnalytics,
  weightedValue,
  type LeadStatRow,
} from '../leads.util';

describe('leads.util', () => {
  describe('stageTransitionError', () => {
    it('allows the pipeline progression and reopen', () => {
      expect(stageTransitionError('new', 'qualified')).toBeNull();
      expect(stageTransitionError('qualified', 'proposal')).toBeNull();
      expect(stageTransitionError('qualified', 'new')).toBeNull();
      expect(stageTransitionError('proposal', 'qualified')).toBeNull();
      expect(stageTransitionError('new', 'lost')).toBeNull();
      expect(stageTransitionError('lost', 'qualified')).toBeNull(); // reopen
      expect(stageTransitionError('new', 'new')).toBeNull(); // no-op
    });
    it('refuses moving to won through update (convert only)', () => {
      expect(stageTransitionError('proposal', 'won')).toMatch(/only by converting/);
      expect(stageTransitionError('qualified', 'won')).toMatch(/only by converting/);
    });
    it('refuses illegal jumps and leaving a terminal won', () => {
      expect(stageTransitionError('new', 'proposal')).toMatch(/Invalid stage transition/);
      expect(stageTransitionError('won', 'qualified')).toMatch(/Invalid stage transition/);
      expect(stageTransitionError('lost', 'proposal')).toMatch(/Invalid stage transition/);
    });
  });

  describe('canConvertFrom', () => {
    it('allows live stages only', () => {
      expect(canConvertFrom('new')).toBe(true);
      expect(canConvertFrom('qualified')).toBe(true);
      expect(canConvertFrom('proposal')).toBe(true);
      expect(canConvertFrom('won')).toBe(false);
      expect(canConvertFrom('lost')).toBe(false);
    });
  });

  describe('weightedValue', () => {
    it('weights by stage probability', () => {
      expect(STAGE_PROBABILITY.proposal).toBe(0.6);
      expect(weightedValue('proposal', 100)).toBe(60);
      expect(weightedValue('won', 250)).toBe(250);
      expect(weightedValue('lost', 999)).toBe(0);
      expect(weightedValue('new', 100)).toBe(10);
    });
  });

  describe('follow-ups (0071)', () => {
    it('isActiveLeadStage / followUpError allow a follow-up only on an open lead', () => {
      for (const s of ['new', 'qualified', 'proposal']) {
        expect(isActiveLeadStage(s)).toBe(true);
        expect(followUpError(s)).toBeNull();
      }
      for (const s of ['won', 'lost']) {
        expect(isActiveLeadStage(s)).toBe(false);
        expect(followUpError(s)).toMatch(/only on an open lead/);
      }
    });

    describe('followUpState', () => {
      const now = '2026-12-06T12:00:00Z';
      it('classifies by calendar day relative to now', () => {
        expect(followUpState(null, now)).toBe('none');
        expect(followUpState('2026-12-05T23:00:00Z', now)).toBe('overdue');
        expect(followUpState('2026-12-06T08:00:00Z', now)).toBe('due'); // same day, earlier time
        expect(followUpState('2026-12-06T20:00:00Z', now)).toBe('due'); // same day, later time
        expect(followUpState('2026-12-07T01:00:00Z', now)).toBe('upcoming');
      });
    });

    describe('isFollowUpDue', () => {
      const now = '2026-12-06T12:00:00Z';
      it('is true for a due or overdue follow-up, false otherwise', () => {
        expect(isFollowUpDue('2026-12-06T09:00:00Z', now)).toBe(true); // due
        expect(isFollowUpDue('2026-12-01T09:00:00Z', now)).toBe(true); // overdue
        expect(isFollowUpDue('2026-12-10T09:00:00Z', now)).toBe(false); // upcoming
        expect(isFollowUpDue(null, now)).toBe(false);
      });
    });
  });

  describe('summarizeLeadAnalytics', () => {
    const rows: LeadStatRow[] = [
      { stage: 'won', source: 'referral', estimated_value: 100000, lost_reason: null },
      { stage: 'won', source: 'tender', estimated_value: 300000, lost_reason: null },
      { stage: 'lost', source: 'referral', estimated_value: 50000, lost_reason: 'Budget cut' },
      { stage: 'lost', source: 'cold', estimated_value: 20000, lost_reason: 'Budget cut' },
      { stage: 'lost', source: 'cold', estimated_value: 10000, lost_reason: null }, // → Unspecified
      { stage: 'qualified', source: 'referral', estimated_value: 80000, lost_reason: null },
      { stage: 'new', source: null, estimated_value: '40000', lost_reason: null }, // null source → other; numeric string
    ];

    it('rolls up the funnel, money buckets and win rate', () => {
      const a = summarizeLeadAnalytics(rows);
      expect(a.total).toBe(7);
      expect(a.won).toBe(2);
      expect(a.lost).toBe(3);
      expect(a.open).toBe(2);
      expect(a.closed).toBe(5);
      expect(a.winRate).toBe(40); // 2 / 5
      expect(a.wonValue).toBe(400000);
      expect(a.lostValue).toBe(80000);
      expect(a.openValue).toBe(120000); // 80000 + 40000
      expect(a.avgWonValue).toBe(200000); // 400000 / 2
    });

    it('breaks down by source, most leads first, with a per-source win rate', () => {
      const a = summarizeLeadAnalytics(rows);
      const ref = a.bySource.find((s) => s.source === 'referral')!;
      expect(ref.count).toBe(3);
      expect(ref.won).toBe(1);
      expect(ref.lost).toBe(1);
      expect(ref.open).toBe(1);
      expect(ref.winRate).toBe(50); // 1 / 2 closed
      expect(ref.value).toBe(230000);
      // referral leads the list (3), cold next (2); a null-source lead folds into 'other'.
      expect(a.bySource[0].source).toBe('referral');
      expect(a.bySource.some((s) => s.source === 'other')).toBe(true);
      const cold = a.bySource.find((s) => s.source === 'cold')!;
      expect(cold.winRate).toBe(0); // 0 / 2 closed
    });

    it('tallies lost reasons, most frequent first, defaulting a blank to Unspecified', () => {
      const a = summarizeLeadAnalytics(rows);
      expect(a.lostReasons[0]).toEqual({ reason: 'Budget cut', count: 2 });
      expect(a.lostReasons).toContainEqual({ reason: 'Unspecified', count: 1 });
    });

    it('leaves rates null when nothing is closed, and handles no leads', () => {
      const openOnly = summarizeLeadAnalytics([
        { stage: 'new', source: 'website', estimated_value: 1000, lost_reason: null },
      ]);
      expect(openOnly.winRate).toBeNull();
      expect(openOnly.avgWonValue).toBeNull();
      expect(openOnly.bySource[0].winRate).toBeNull();

      const empty = summarizeLeadAnalytics([]);
      expect(empty.total).toBe(0);
      expect(empty.winRate).toBeNull();
      expect(empty.avgWonValue).toBeNull();
      expect(empty.bySource).toEqual([]);
      expect(empty.lostReasons).toEqual([]);
    });
  });
});
