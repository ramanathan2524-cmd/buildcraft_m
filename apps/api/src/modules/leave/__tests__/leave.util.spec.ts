import { describe, it, expect } from 'vitest';
import {
  accruedQuota,
  canCancel,
  carryForward,
  computeBalance,
  isWorkingDay,
  rangesOverlap,
  requestWorkingDays,
  transitionError,
  workingDaysBetween,
} from '../leave.util';

describe('leave.util', () => {
  describe('workingDaysBetween', () => {
    it('counts Mon–Fri inclusive and excludes weekends', () => {
      // 2026-06-01 is a Monday; Mon–Fri = 5 working days
      expect(workingDaysBetween('2026-06-01', '2026-06-05')).toBe(5);
      // Mon–Sun spans a weekend => still 5
      expect(workingDaysBetween('2026-06-01', '2026-06-07')).toBe(5);
      // a single weekday
      expect(workingDaysBetween('2026-06-03', '2026-06-03')).toBe(1);
      // a Saturday–Sunday only => 0
      expect(workingDaysBetween('2026-06-06', '2026-06-07')).toBe(0);
    });
    it('is zero for an inverted or unparseable range', () => {
      expect(workingDaysBetween('2026-06-05', '2026-06-01')).toBe(0);
      expect(workingDaysBetween('nope', '2026-06-01')).toBe(0);
    });
    it('excludes public holidays that fall on weekdays', () => {
      // Mon–Fri with 2026-06-03 (a Wednesday) a holiday => 4
      expect(workingDaysBetween('2026-06-01', '2026-06-05', new Set(['2026-06-03']))).toBe(4);
      // a holiday on a Saturday is already excluded — no double subtraction
      expect(workingDaysBetween('2026-06-01', '2026-06-07', new Set(['2026-06-06']))).toBe(5);
      // every weekday a holiday => 0
      expect(workingDaysBetween('2026-06-01', '2026-06-05',
        new Set(['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05']))).toBe(0);
    });
  });

  describe('isWorkingDay', () => {
    it('is true on weekdays and false on weekends', () => {
      expect(isWorkingDay('2026-06-01')).toBe(true);  // Monday
      expect(isWorkingDay('2026-06-05')).toBe(true);  // Friday
      expect(isWorkingDay('2026-06-06')).toBe(false); // Saturday
      expect(isWorkingDay('2026-06-07')).toBe(false); // Sunday
    });
    it('is false on a weekday that is a public holiday, and on an unparseable date', () => {
      expect(isWorkingDay('2026-06-03', new Set(['2026-06-03']))).toBe(false);
      expect(isWorkingDay('nope')).toBe(false);
    });
  });

  describe('requestWorkingDays', () => {
    it('counts the full working days for a whole-day request', () => {
      expect(requestWorkingDays('2026-06-01', '2026-06-05', false)).toBe(5);
      expect(requestWorkingDays('2026-06-01', '2026-06-05', false, new Set(['2026-06-03']))).toBe(4);
    });
    it('counts 0.5 for a half day on a working day', () => {
      expect(requestWorkingDays('2026-06-01', '2026-06-01', true)).toBe(0.5); // Monday
    });
    it('counts 0 for a half day on a weekend or holiday', () => {
      expect(requestWorkingDays('2026-06-06', '2026-06-06', true)).toBe(0); // Saturday
      expect(requestWorkingDays('2026-06-03', '2026-06-03', true, new Set(['2026-06-03']))).toBe(0);
    });
  });

  describe('rangesOverlap', () => {
    it('detects overlap and adjacency correctly', () => {
      expect(rangesOverlap('2026-06-01', '2026-06-05', '2026-06-05', '2026-06-10')).toBe(true); // touch on 05
      expect(rangesOverlap('2026-06-01', '2026-06-04', '2026-06-05', '2026-06-10')).toBe(false); // gap
      expect(rangesOverlap('2026-06-01', '2026-06-30', '2026-06-10', '2026-06-12')).toBe(true); // contained
    });
  });

  describe('transitionError', () => {
    it('allows pending→approved/rejected/cancelled and approved→cancelled only', () => {
      expect(transitionError('pending', 'approved')).toBeNull();
      expect(transitionError('pending', 'rejected')).toBeNull();
      expect(transitionError('pending', 'cancelled')).toBeNull();
      expect(transitionError('approved', 'cancelled')).toBeNull();
      expect(transitionError('approved', 'rejected')).toMatch(/cannot move/);
      expect(transitionError('rejected', 'approved')).toMatch(/cannot move/);
      expect(transitionError('cancelled', 'approved')).toMatch(/cannot move/);
    });
  });

  describe('canCancel', () => {
    it('allows cancelling a pending request any time', () => {
      expect(canCancel('pending', '2026-01-01', '2026-06-01')).toBe(true);
    });
    it('allows cancelling an approved request only before it starts', () => {
      expect(canCancel('approved', '2026-06-10', '2026-06-01')).toBe(true); // future
      expect(canCancel('approved', '2026-06-01', '2026-06-01')).toBe(false); // starts today
      expect(canCancel('approved', '2026-05-20', '2026-06-01')).toBe(false); // already started
    });
    it('never allows cancelling a terminal request', () => {
      expect(canCancel('rejected', '2026-12-01', '2026-06-01')).toBe(false);
      expect(canCancel('cancelled', '2026-12-01', '2026-06-01')).toBe(false);
    });
  });

  describe('accruedQuota', () => {
    it('gives the whole quota for annual accrual regardless of date', () => {
      expect(accruedQuota(20, 'annual', '2026-03-15')).toBe(20);
      expect(accruedQuota(20, 'annual', '2026-01-01')).toBe(20);
    });
    it('accrues 1/12 per elapsed month for monthly accrual', () => {
      expect(accruedQuota(12, 'monthly', '2026-01-10')).toBe(1);  // Jan => 1/12
      expect(accruedQuota(12, 'monthly', '2026-03-31')).toBe(3);  // Mar => 3/12
      expect(accruedQuota(12, 'monthly', '2026-12-05')).toBe(12); // Dec => full
      expect(accruedQuota(20, 'monthly', '2026-06-15')).toBe(10); // 20*6/12
    });
    it('treats an unknown mode as annual and clamps non-positive quotas', () => {
      expect(accruedQuota(20, 'weekly', '2026-03-15')).toBe(20);
      expect(accruedQuota(0, 'monthly', '2026-06-15')).toBe(0);
      expect(accruedQuota(-5, 'annual', '2026-06-15')).toBe(0);
    });
  });

  describe('carryForward', () => {
    it('carries prior-year unused days up to the cap', () => {
      expect(carryForward(20, 12, 5)).toBe(5);   // 8 unused, capped at 5
      expect(carryForward(20, 17, 5)).toBe(3);    // 3 unused, under the cap
      expect(carryForward(20, 20, 5)).toBe(0);    // none unused
    });
    it('carries nothing with a zero cap or over-use', () => {
      expect(carryForward(20, 10, 0)).toBe(0);
      expect(carryForward(20, 25, 5)).toBe(0);    // over-used → clamp at 0
    });
    it('rounds to 0.1', () => {
      expect(carryForward(10, 7.25, 5)).toBe(2.8); // 2.75 → 2.8
    });
  });

  describe('computeBalance', () => {
    it('derives remaining = quota − used (can go negative on overuse)', () => {
      expect(computeBalance(20, 7)).toEqual({ quota: 20, used: 7, remaining: 13 });
      expect(computeBalance(10, 12.5)).toEqual({ quota: 10, used: 12.5, remaining: -2.5 });
    });
  });
});
