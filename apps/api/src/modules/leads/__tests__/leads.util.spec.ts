import { describe, it, expect } from 'vitest';
import {
  canConvertFrom,
  followUpError,
  followUpState,
  isActiveLeadStage,
  isFollowUpDue,
  stageTransitionError,
  STAGE_PROBABILITY,
  weightedValue,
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
});
