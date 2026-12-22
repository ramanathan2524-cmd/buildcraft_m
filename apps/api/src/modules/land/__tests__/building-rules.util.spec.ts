import { describe, expect, it } from 'vitest';
import { checkFeasibility, type FeasibilityInput } from '../building-rules.util';

const check = (o: Partial<FeasibilityInput> = {}) =>
  checkFeasibility({ plotAreaSqm: 216, roadWidthM: 9, buildingHeightM: 9, dwellings: 2, commercialSqm: 0, area: 'other', ...o });

describe('building rules (TNCDBR 2019, rules 35 & 49)', () => {
  it('small building: FSI, limits and setbacks', () => {
    const r = check({ plotWidthM: 12, plotDepthM: 18 });
    expect(r).toMatchObject({ allowed: true, category: 'small', maxFloorAreaSqm: 432, maxHeightM: 12, maxDwellings: 16 });
    expect(r.setbacks).toMatchObject({ frontM: 1.5, rearM: 1.5, sideM: 1.5, sides: 2 });
    expect(r.footprintSqm).toBe(135); // (12 − 3) × (18 − 3)
    expect(r.floorsToUseFsi).toBe(4);
  });

  it.each([[9, 1.5], [9.1, 3], [18, 3], [18.1, 4.5], [30.5, 4.5], [30.6, 6]])('front setback on a %s m road is %s m', (road, m) => {
    expect(check({ roadWidthM: road }).setbacks.frontM).toBe(m);
  });

  it('side and rear setbacks follow height and plot width', () => {
    expect(check({ buildingHeightM: 7, plotWidthM: 9 }).setbacks).toMatchObject({ sideM: 1, sides: 1, rearM: 0 });
    expect(check({ buildingHeightM: 7, plotWidthM: 9.5 }).setbacks).toMatchObject({ sideM: 1, sides: 2 });
    expect(check({ plotWidthM: 6 }).setbacks).toMatchObject({ sideM: 1, sides: 1, rearM: 1.5 });
    expect(check({ plotWidthM: 8 }).setbacks).toMatchObject({ sideM: 1.5, sides: 1 });
  });

  it('narrow roads limit height, homes and shops', () => {
    expect(check({ roadWidthM: 5 }).allowed).toBe(true);
    expect(check({ roadWidthM: 5, buildingHeightM: 10 }).allowed).toBe(false);
    expect(check({ roadWidthM: 5, dwellings: 9 }).allowed).toBe(false);
    expect(check({ roadWidthM: 5, commercialSqm: 50 }).allowed).toBe(false);
    expect(check({ roadWidthM: 2.9 }).allowed).toBe(false);
  });

  it('bigger buildings need a 9 m road and larger setbacks', () => {
    expect(check({ dwellings: 17, roadWidthM: 8.9 }).allowed).toBe(false);
    const r = check({ dwellings: 17, roadWidthM: 9, buildingHeightM: 18 });
    expect(r).toMatchObject({ allowed: true, category: 'large' });
    expect(r.setbacks).toMatchObject({ frontM: 3, sideM: 3, rearM: 3 });
    expect(check({ buildingHeightM: 16 }).setbacks.sideM).toBe(2.5);
    expect(check({ buildingHeightM: 19 }).allowed).toBe(false);
  });

  it('continuous building and EWS areas', () => {
    expect(check({ area: 'continuous', roadWidthM: 3 }).setbacks).toMatchObject({ frontM: 1.5, sideM: 0, rearM: 0 });
    expect(check({ area: 'ews', roadWidthM: 3 }).setbacks).toMatchObject({ frontM: 1, sideM: 0 });
  });

  it('premium FSI by road width, priced at half the guideline value', () => {
    expect(check({ roadWidthM: 8.9 }).premium).toBeNull();
    expect(check({ roadWidthM: 9 }).premium).toMatchObject({ percent: 30, extraFloorAreaSqm: 129.6, charge: null });
    expect(check({ roadWidthM: 12 }).premium?.percent).toBe(40);
    expect(check({ roadWidthM: 18, guidelinePerSqm: 1000 }).premium).toMatchObject({ percent: 50, charge: 108000 });
  });

  it('says so when setbacks use up the plot', () => {
    const r = check({ plotWidthM: 3, plotDepthM: 3 });
    expect(r.footprintSqm).toBe(0);
    expect(r.allowed).toBe(false);
  });
});
