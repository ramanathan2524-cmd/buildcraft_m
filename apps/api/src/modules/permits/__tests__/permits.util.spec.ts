import { describe, expect, it } from 'vitest';
import { findCity } from '../../building/cities';
import { checkPlan, type PlanInput } from '../../building/plan-rules.util';
import { defaultExpiry, permitAlert, permitList } from '../permits.util';

const house: PlanInput = {
  city: 'chennai', areaType: 'other', plotAreaSqm: 220, roadWidthM: 9, heightM: 7, homes: 1, floors: [{ name: 'G', use: 'homes', areaSqm: 90 }],
  cars: 2, twoWheelers: 0, hasSewer: true, quality: 'standard', lifts: 0, compoundWall: false,
};
const list = (input: PlanInput) => permitList({ input, rules: checkPlan(input, findCity(input.city)!) });
const keys = (input: PlanInput) => list(input).map((p) => p.key);

describe('permitList', () => {
  it('keeps a small house short: one approval, no stage checks, no completion certificate', () => {
    expect(keys(house)).toEqual(['demolition', 'building', 'labour', 'temporary-power', 'commencement', 'power', 'water', 'tax']);
    expect(list(house).find((p) => p.key === 'building')).toMatchObject({ authority: 'State single window portal', certain: false });
  });

  it('adds the high-rise, lift, sale and stage approvals to a tower', () => {
    const tower = {
      ...house, plotAreaSqm: 6000, roadWidthM: 18, heightM: 45, homes: 120, lifts: 3,
      floors: Array.from({ length: 14 }, (_, k) => ({ name: `F${k}`, use: 'homes' as const, areaSqm: 1500 })),
    };
    expect(keys(tower)).toEqual([
      'demolition', 'planning', 'building', 'fire', 'airport', 'environment', 'rera', 'labour', 'temporary-power', 'commencement',
      'plinth', 'last-storey', 'fire-final', 'lift', 'completion', 'power', 'water', 'tax']);
    const byKey = Object.fromEntries(list(tower).map((p) => [p.key, p]));
    expect(byKey.fire.certain).toBe(true);
    expect(byKey.completion.certain).toBe(true);
    expect(byKey.rera.certain).toBe(false);
  });

  it('gives a general list, all unsure items marked, when there is no design yet', () => {
    const general = permitList(null);
    expect(general.map((p) => p.key)).toContain('planning');
    expect(general.find((p) => p.key === 'completion')!.certain).toBe(false);
    expect(new Set(general.map((p) => p.key)).size).toBe(general.length);
  });
});

describe('permitAlert', () => {
  const p = { key: 'planning', status: 'granted' as const, due_on: null, granted_on: '2026-01-01', expires_on: '2027-01-10' };
  it('warns 90 days before a permit ends, and stops once the building is complete', () => {
    expect(permitAlert(p, '2026-10-11')).toEqual({ alert: null, days: 91 });
    expect(permitAlert(p, '2026-10-12')).toEqual({ alert: 'expiring', days: 90 });
    expect(permitAlert(p, '2027-01-10').alert).toBe('expiring');
    expect(permitAlert(p, '2027-01-11')).toEqual({ alert: 'expired', days: -1 });
    expect(permitAlert(p, '2027-01-11', true).alert).toBeNull();
    expect(permitAlert({ ...p, key: 'fire' }, '2027-01-11', true).alert).toBe('expired');
  });
  it('warns about target dates until the permit is granted or not needed', () => {
    const due = { key: null, status: 'todo' as const, due_on: '2026-12-20', granted_on: null, expires_on: null };
    expect(permitAlert(due, '2026-12-12').alert).toBeNull();
    expect(permitAlert(due, '2026-12-13').alert).toBe('due_soon');
    expect(permitAlert(due, '2026-12-21')).toEqual({ alert: 'overdue', days: -1 });
    expect(permitAlert({ ...due, status: 'not_needed' }, '2026-12-21').alert).toBeNull();
  });
});

it('fills five years for planning and building permits only', () => {
  expect(defaultExpiry('planning', '2026-12-23')).toBe('2031-12-22');
  expect(defaultExpiry('building', '2028-02-29')).toBe('2033-02-28');
  expect(defaultExpiry('fire', '2026-12-23')).toBeNull();
});
