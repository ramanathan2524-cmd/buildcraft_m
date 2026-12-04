import { describe, it, expect } from 'vitest';
import { canConvertFrom, stageTransitionError, STAGE_PROBABILITY, weightedValue } from '../leads.util';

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
});
