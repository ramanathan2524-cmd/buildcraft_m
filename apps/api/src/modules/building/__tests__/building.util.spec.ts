import { describe, expect, it } from 'vitest';
import { CITIES, findCity } from '../cities';
import { RATE_DEFS, STAGES, costPlan, defaultRates } from '../cost.util';
import { SQFT, checkPlan, parkingNeeded, type CheckStatus, type PlanInput } from '../plan-rules.util';

const chennai = findCity('chennai')!;
const village = findCity('village-panchayat')!;
/** A 40 x 60 ft plot with a ground + 1 house of 1,000 sq ft a floor. */
const house: PlanInput = {
  city: 'chennai', areaType: 'other', plotAreaSqm: 2400 * SQFT, plotWidthM: 12.192, plotDepthM: 18.288, roadWidthM: 9, heightM: 7, homes: 1,
  floors: [{ name: 'Ground', use: 'homes', areaSqm: 1000 * SQFT }, { name: 'First', use: 'homes', areaSqm: 1000 * SQFT }],
  frontM: 1.5, rearM: 1, leftM: 1, rightM: 1, cars: 3, twoWheelers: 0, hasSewer: true, quality: 'standard', lifts: 0, compoundWall: true,
};
const status = (i: PlanInput, key: string, city = chennai): CheckStatus | undefined => checkPlan(i, city).checks.find((c) => c.key === key)?.status;
const flat = (n: number, areaSqm: number, use: 'homes' | 'shops' = 'homes') => Array.from({ length: n }, (_, k) => ({ name: `F${k}`, use, areaSqm }));

describe('checkPlan', () => {
  it('passes a normal two-floor house', () => {
    const r = checkPlan(house, chennai);
    expect(r.checks.filter((c) => c.status === 'fix')).toEqual([]);
    expect(r.fsi).toEqual({ used: 0.83, normal: 2, maxFloorAreaSqm: 445.93 });
    expect(r.selfCertification).toBe(true);
    expect(r.authority).toContain('CMDA');
    expect(status(house, 'completion')).toBe('ok');
  });

  it('finds too little open space, and asks when distances are missing', () => {
    expect(status({ ...house, leftM: 0.9 }, 'setbacks')).toBe('fix');
    expect(status({ ...house, frontM: undefined }, 'setbacks')).toBe('include');
    // A "30 ft" road is 9.14 m, so the front gap is 3 m, and the design is told why.
    const thirtyFt = checkPlan({ ...house, roadWidthM: 9.144 }, chennai).checks.find((c) => c.key === 'setbacks')!;
    expect(thirtyFt.status).toBe('fix');
    expect(thirtyFt.detail).toContain('front is 1.5 m (4.9 ft), needs 3 m (9.8 ft)');
    expect(thirtyFt.detail).toContain('Measure the road');
    // 9 m plot: one side is enough.
    expect(status({ ...house, plotWidthM: 9, plotDepthM: 24.77, leftM: 1, rightM: 0 }, 'setbacks')).toBe('ok');
    // Continuous building area: front only.
    expect(status({ ...house, areaType: 'continuous', rearM: 0, leftM: 0, rightM: 0 }, 'setbacks')).toBe('ok');
  });

  it('finds a floor that does not fit between the setbacks', () => {
    // (12.192 - 2) x (18.288 - 1.5) = 171.1 sq m
    expect(status({ ...house, floors: flat(2, 171) }, 'footprint')).toBe('ok');
    expect(status({ ...house, floors: flat(2, 172) }, 'footprint')).toBe('fix');
  });

  it('uses normal FSI, then premium FSI by road width, then refuses', () => {
    const plot = { ...house, plotAreaSqm: 100, plotWidthM: undefined, plotDepthM: undefined };
    expect(status({ ...plot, floors: flat(2, 100) }, 'fsi')).toBe('ok');
    const premium = checkPlan({ ...plot, floors: flat(2, 130), guidelinePerSqm: 10000 }, chennai);
    expect(premium.premium).toEqual({ extraSqm: 60, charge: 300000 });
    expect(status({ ...plot, floors: flat(2, 131) }, 'fsi')).toBe('fix');
    expect(status({ ...plot, roadWidthM: 8.9, floors: flat(2, 101) }, 'fsi')).toBe('fix');
  });

  it('never calls a limit that changed after 2019 "ok"', () => {
    const three = { ...house, floors: flat(3, 90), rearM: 2, leftM: 1.5, rightM: 1.5, cars: 4, roadWidthM: 7 };
    expect(status({ ...three, heightM: 12 }, 'height')).toBe('ok');
    expect(status({ ...three, heightM: 13 }, 'height')).toBe('confirm');
    // Above 14 m the bigger-building table applies, and this road is too narrow for it.
    expect(status({ ...three, heightM: 14.1 }, 'road')).toBe('fix');
    const narrow = { ...house, roadWidthM: 5 };
    expect(status({ ...narrow, heightM: 9 }, 'height')).toBe('ok');
    expect(status({ ...narrow, heightM: 10 }, 'height')).toBe('confirm');
    expect(status({ ...narrow, heightM: 10.1 }, 'height')).toBe('fix');
    expect(status({ ...house, heightM: 18.3 }, 'height')).toBe('ok');
    expect(status({ ...house, heightM: 19 }, 'height')).toBe('confirm');
    expect(status({ ...three, homes: 5, heightM: 12 }, 'completion')).toBe('confirm');
    expect(status(house, 'approval')).toBe('confirm');
  });

  it('counts floors, with one more allowed over stilt parking', () => {
    const stilt = { name: 'Stilt', use: 'parking' as const, areaSqm: 90 };
    expect(status({ ...house, heightM: 12, floors: [stilt, ...flat(3, 90)] }, 'height')).toBe('ok');
    expect(status({ ...house, heightM: 12, floors: flat(4, 90) }, 'height')).toBe('fix');
  });

  it('applies high rise rules by road width and height', () => {
    const tower: PlanInput = { ...house, plotAreaSqm: 4000, plotWidthM: 50, plotDepthM: 80, roadWidthM: 18, heightM: 42.5, homes: 100, floors: flat(13, 900), frontM: 10, rearM: 10, leftM: 10, rightM: 10 };
    const r = checkPlan(tower, chennai);
    expect(r.category).toBe('high_rise');
    expect(r.fsi.normal).toBe(3.25);
    expect(status(tower, 'setbacks')).toBe('ok'); // 7 + 3 for 12.5 m above 30
    expect(status({ ...tower, rearM: 9.9 }, 'setbacks')).toBe('fix');
    expect(status({ ...tower, roadWidthM: 11.9 }, 'road')).toBe('fix');
    expect(checkPlan({ ...tower, roadWidthM: 15 }, chennai).fsi.normal).toBe(2.5);
    expect(status({ ...tower, floors: [{ name: 'G', use: 'homes', areaSqm: 2001 }] }, 'coverage')).toBe('fix');
    expect(r.needs.solarKw).toBe(30); // a third of a 900 sq m roof at 10 sq m a kW
    expect(status(tower, 'open-space')).toBe('include');
    expect(status(tower, 'shelter')).toBe('include');
  });

  it('asks for longer wide roads in cities, and warns on hill stations', () => {
    const tall = { ...house, heightM: 15, roadWidthM: 12 };
    const detail = (key: string) => checkPlan(tall, findCity(key)!).checks.find((c) => c.key === 'road-length')!.detail;
    expect(detail('madurai')).toContain('250 m');
    expect(detail('municipality')).toContain('100 m');
    expect(checkPlan(house, findCity('hill-station')!).verdict).toBe('confirm');
    expect(checkPlan(house, findCity('hill-station')!).selfCertification).toBe(false);
  });

  it('limits self-certification to the reported sizes', () => {
    const self = (i: Partial<PlanInput>) => checkPlan({ ...house, ...i }, chennai).selfCertification;
    expect(self({ plotAreaSqm: 2500 * SQFT })).toBe(true);
    expect(self({ plotAreaSqm: 2501 * SQFT })).toBe(false);
    expect(self({ homes: 7 })).toBe(false);
    expect(self({ floors: [...flat(1, 90), ...flat(1, 50, 'shops')] })).toBe(false);
    expect(self({ homes: 0, plotAreaSqm: 2000 * SQFT, floors: flat(1, 1500 * SQFT, 'shops') })).toBe(true);
    expect(self({ homes: 0, plotAreaSqm: 2000 * SQFT, floors: flat(2, 700 * SQFT, 'shops') })).toBe(false);
  });
});

describe('parkingNeeded (Annexure IV)', () => {
  it('follows column A in towns and column B in panchayats', () => {
    expect(parkingNeeded(1, 25, 0, chennai)).toEqual({ cars: 0, twoWheelers: 0 });
    expect(parkingNeeded(1, 50, 0, chennai)).toEqual({ cars: 0, twoWheelers: 1 });
    expect(parkingNeeded(4, 280, 0, chennai)).toEqual({ cars: 2, twoWheelers: 4 });
    expect(parkingNeeded(4, 280, 0, village)).toEqual({ cars: 0, twoWheelers: 4 });
    expect(parkingNeeded(2, 200, 0, chennai)).toEqual({ cars: 3, twoWheelers: 0 });
    expect(parkingNeeded(2, 200, 0, village)).toEqual({ cars: 1, twoWheelers: 2 });
  });
  it('adds visitors above six homes, and shops by the part of 50 sq m', () => {
    expect(parkingNeeded(10, 1500, 0, chennai)).toEqual({ cars: 22, twoWheelers: 0 });
    expect(parkingNeeded(0, 0, 50, chennai)).toEqual({ cars: 0, twoWheelers: 0 });
    expect(parkingNeeded(0, 0, 151, chennai)).toEqual({ cars: 3, twoWheelers: 3 });
  });
});

describe('costPlan', () => {
  const cost = (i: PlanInput, rates = defaultRates(chennai)) => costPlan(i, checkPlan(i, chennai), rates);
  it('splits the building cost into stages that add up', () => {
    expect(STAGES.reduce((s, [, p]) => s + p, 0)).toBe(100);
    const c = cost(house);
    expect(c.buildingTotal).toBeCloseTo(2000 * 2450, 0);
    expect(c.lines.find((l) => l.label.startsWith('Columns'))!.amount).toBeCloseTo(2000 * 588, 0);
    expect(c.lines.reduce((s, l) => s + l.amount, 0)).toBeCloseTo(c.total, 2);
  });
  it('prices the extras and charges once each', () => {
    const c = cost(house);
    const wall = 2 * (12.192 + 18.288) * 6500;
    const construction = 4900000 + wall + 150000;
    expect(c.extrasTotal).toBeCloseTo(wall + 150000, 0);
    // Self-certification at 100 per sq ft, 5% design, 5% set aside.
    expect(c.chargesTotal).toBeCloseTo(200000 + construction * 0.1, 0);
    expect(c.perSqft).toBeCloseTo(c.total / 2000, 1);
  });
  it('charges scrutiny instead of the flat fee when self-certification does not apply', () => {
    const c = cost({ ...house, homes: 7 });
    expect(c.lines.some((l) => l.label === 'Self-certification fee')).toBe(false);
    expect(c.lines.find((l) => l.label.startsWith('Plan scrutiny'))!.amount).toBeCloseTo(2000 * SQFT * 2, 1);
    expect(c.notIncluded[0]).toContain('ask the planning authority');
  });
  it('says so when a charge cannot be priced', () => {
    const c = cost({ ...house, floors: flat(2, 240) });
    expect(c.lines.some((l) => l.label === 'Premium FSI')).toBe(false);
    expect(c.notIncluded.join()).toContain('Premium FSI charge');
  });
  it('adds a septic tank without a sewer, and uses the firm rates', () => {
    expect(cost({ ...house, hasSewer: false }).lines.some((l) => l.label === 'Septic tank')).toBe(true);
    expect(cost(house, { ...defaultRates(chennai), standard: 3000 }).buildingTotal).toBeCloseTo(6000000, 0);
    expect(cost(house).materials.find((m) => m.label === 'Cement')!.quantity).toBe(800);
  });
  it('has a usable profile for every place', () => {
    expect(new Set(CITIES.map((c) => c.key)).size).toBe(CITIES.length);
    for (const c of CITIES) for (const d of RATE_DEFS) expect(defaultRates(c)[d.key]).toBeGreaterThanOrEqual(0);
    expect(defaultRates(findCity('coimbatore')!)).toMatchObject({ standard: 2230, permit: 88, cement: 400 });
  });
});
