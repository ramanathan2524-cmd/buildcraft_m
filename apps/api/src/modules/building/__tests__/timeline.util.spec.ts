import { describe, expect, it } from 'vitest';
import { findCity } from '../cities';
import { costPlan, defaultRates } from '../cost.util';
import { checkPlan, type PlanInput } from '../plan-rules.util';
import { emi, planTimeline } from '../timeline.util';

const house: PlanInput = {
  city: 'chennai', areaType: 'other', plotAreaSqm: 222.967296, roadWidthM: 9, heightM: 7, homes: 1,
  floors: [{ name: 'G', use: 'parking', areaSqm: 90 }, { name: '1', use: 'homes', areaSqm: 90 }, { name: '2', use: 'homes', areaSqm: 90 }],
  cars: 2, twoWheelers: 0, hasSewer: false, quality: 'standard', lifts: 1, compoundWall: true,
};
const run = (extra: Partial<PlanInput> = {}) => {
  const input = { ...house, ...extra };
  const city = findCity('chennai')!;
  const cost = costPlan(input, checkPlan(input, city), defaultRates(city));
  return { cost, t: planTimeline(input, cost) };
};

describe('planTimeline', () => {
  it('spreads exactly the whole cost, for any length of build', () => {
    for (const months of [undefined, 1, 2, 7, 12, 120]) {
      const { cost, t } = run({ months });
      expect(t.payments).toHaveLength(t.months);
      expect(t.payments.at(-1)!.cumulative).toBeCloseTo(cost.total, 2);
      expect(t.payments.every((p) => p.amount >= 0)).toBe(true);
    }
  });
  it('knows when each kind of work happens', () => {
    const { t } = run({ months: 10 });
    const known = t.work.filter((w) => !(w.from === 0 && w.to === 10)).map((w) => w.label);
    // Only site set-up runs from start to end. A renamed cost line would land here too.
    expect(t.work.length - known.length).toBe(1);
  });
  it('spends own money first, then the loan', () => {
    const { cost, t } = run({ ownMoney: 2000000, loanRatePct: 9, loanYears: 20 });
    expect(t.payments[0].loan).toBe(0);
    expect(t.payments.reduce((s, p) => s + p.loan, 0)).toBeCloseTo(cost.total - 2000000, 2);
    expect(t.loan!.amount).toBeCloseTo(cost.total - 2000000, 2);
    expect(t.loan!.emi).toBeCloseTo(emi(cost.total - 2000000, 9, 20), 6);
    expect(t.loan!.interestWhileBuilding).toBeGreaterThan(0);
    expect(run().t.loan).toBeNull();
    expect(run({ ownMoney: 1e12, loanRatePct: 9, loanYears: 20 }).t.loan).toBeNull();
  });
  it('matches the standard EMI figure', () => {
    // 10 lakh at 9% for 20 years is 8,997 a month.
    expect(emi(1000000, 9, 20)).toBeCloseTo(8997.26, 1);
    expect(emi(1200000, 0, 10)).toBe(10000);
  });
});
