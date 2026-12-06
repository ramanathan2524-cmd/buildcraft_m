import { describe, it, expect } from 'vitest';
import {
  budgetStatus,
  normalizeNearThreshold,
  summarizeBudgetHealth,
  toBudgetHealthLine,
  utilizationPct,
  type BudgetRow,
} from '../finance.util';

describe('finance.util (budget health)', () => {
  describe('utilizationPct', () => {
    it('is actual/budget as a 1-dp percent, null without a budget', () => {
      expect(utilizationPct(1000, 250)).toBe(25);
      expect(utilizationPct(3, 1)).toBe(33.3); // rounded to 1 dp
      expect(utilizationPct(0, 500)).toBeNull();
      expect(utilizationPct(-10, 5)).toBeNull();
    });
  });

  describe('budgetStatus', () => {
    it('classifies under / near / over against the threshold', () => {
      expect(budgetStatus(1000, 500)).toBe('under');
      expect(budgetStatus(1000, 900)).toBe('near'); // exactly at 90% default
      expect(budgetStatus(1000, 950)).toBe('near');
      expect(budgetStatus(1000, 1000)).toBe('near'); // 100% consumed but not over
      expect(budgetStatus(1000, 1000.01)).toBe('over');
      expect(budgetStatus(1000, 500, 40)).toBe('near'); // tuned threshold 40%
    });
    it('is no_budget when there is no budget line', () => {
      expect(budgetStatus(0, 0)).toBe('no_budget');
      expect(budgetStatus(0, 250)).toBe('no_budget');
    });
  });

  describe('toBudgetHealthLine', () => {
    it('coerces, computes remaining/utilisation/status, drops nothing internal', () => {
      const row: BudgetRow = { cost_code_id: 'cc1', code: '01', name: 'Concrete', budget: '1000.00', actual: '910.5' };
      expect(toBudgetHealthLine(row)).toEqual({
        costCodeId: 'cc1', code: '01', name: 'Concrete',
        budget: 1000, actual: 910.5, remaining: 89.5, utilizationPct: 91.1, status: 'near',
      });
    });
    it('marks an over-budget line and a negative remaining', () => {
      const row: BudgetRow = { cost_code_id: 'cc2', code: '02', name: 'Steel', budget: '500', actual: '650' };
      const line = toBudgetHealthLine(row);
      expect(line.status).toBe('over');
      expect(line.remaining).toBe(-150);
      expect(line.utilizationPct).toBe(130);
    });
  });

  describe('summarizeBudgetHealth', () => {
    it('rolls totals and counts and judges the aggregate status on summed budget vs actual', () => {
      const lines = [
        toBudgetHealthLine({ cost_code_id: 'a', code: '01', name: 'A', budget: 1000, actual: 400 }), // under
        toBudgetHealthLine({ cost_code_id: 'b', code: '02', name: 'B', budget: 500, actual: 650 }),  // over
        toBudgetHealthLine({ cost_code_id: 'c', code: '03', name: 'C', budget: 0, actual: 100 }),     // no_budget
      ];
      const s = summarizeBudgetHealth(lines);
      expect(s.budget).toBe(1500);
      expect(s.actual).toBe(1150);
      expect(s.remaining).toBe(350);
      expect(s.utilizationPct).toBe(76.7);
      expect(s.status).toBe('under'); // 1150/1500 under 90%
      expect(s).toMatchObject({ overCount: 1, nearCount: 0, noBudgetCount: 1 });
    });
  });

  describe('normalizeNearThreshold', () => {
    it('clamps to 1..100 and defaults on garbage', () => {
      expect(normalizeNearThreshold(80)).toBe(80);
      expect(normalizeNearThreshold('75')).toBe(75);
      expect(normalizeNearThreshold(0)).toBe(1);
      expect(normalizeNearThreshold(150)).toBe(100);
      expect(normalizeNearThreshold(undefined)).toBe(90);
      expect(normalizeNearThreshold('abc')).toBe(90);
    });
  });
});
