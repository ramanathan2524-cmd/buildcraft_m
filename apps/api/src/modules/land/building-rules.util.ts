/**
 * Early feasibility check from the Tamil Nadu Combined Development and Building
 * Rules, 2019 (as published February 2019): rule 35 (non high rise buildings)
 * and rule 49 (premium FSI). Page numbers refer to that document.
 *
 * It covers residential and commercial buildings up to 18.30 m only. The rules
 * have been amended since, so results carry a notice and must be confirmed.
 */
export type BuildingArea = 'other' | 'continuous' | 'ews';

export interface FeasibilityInput {
  plotAreaSqm: number;
  roadWidthM: number;
  buildingHeightM: number;
  dwellings: number;
  commercialSqm: number;
  area: BuildingArea;
  plotWidthM?: number;
  plotDepthM?: number;
  /** Guideline value per sq m, when known: prices the premium FSI. */
  guidelinePerSqm?: number;
}

export interface Feasibility {
  allowed: boolean;
  issues: string[];
  category: 'small' | 'large';
  rule: string;
  maxHeightM: number;
  maxFloors: string | null;
  maxDwellings: number | null;
  maxCommercialSqm: number | null;
  fsi: number;
  maxFloorAreaSqm: number;
  premium: { percent: number; extraFloorAreaSqm: number; charge: number | null } | null;
  setbacks: { frontM: number; rearM: number; sideM: number; sides: 0 | 1 | 2; note: string | null };
  footprintSqm: number | null;
  /** Whole floors of that footprint needed to use the normal FSI. */
  floorsToUseFsi: number | null;
  notice: string;
}

const FSI = 2.0;
export const RULES_NOTICE =
  'Based on the Tamil Nadu Combined Development and Building Rules as published in February 2019. ' +
  'They have been amended since. Confirm with CMDA, DTCP or the local body before you design or buy.';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function frontSetback(road: number, category: 'small' | 'large'): number {
  if (road > 30.5) return 6;
  if (road > 18) return 4.5;
  if (road > 9 || category === 'large') return 3;
  return 1.5;
}

export function checkFeasibility(i: FeasibilityInput): Feasibility {
  // Rule 35(1)(a) covers up to 16 dwellings, 300 sq m commercial and 12 m; anything bigger is 35(1)(b).
  const category = i.dwellings <= 16 && i.commercialSqm <= 300 && i.buildingHeightM <= 12 ? 'small' : 'large';
  const issues: string[] = [];
  let maxHeightM = 18.3;
  let maxFloors: string | null = null;
  let maxDwellings: number | null = null;
  let maxCommercialSqm: number | null = null;

  if (category === 'small') {
    const narrow = i.area === 'other' && i.roadWidthM < 6;
    maxHeightM = narrow ? 9 : 12;
    maxFloors = narrow ? 'Ground + 1, or stilt + 2' : 'Ground + 2, or stilt + 3';
    maxDwellings = narrow ? 8 : 16;
    maxCommercialSqm = narrow || i.area === 'ews' ? 0 : 300;
    if (i.roadWidthM < 3) issues.push('The road must be at least 3.0 m wide.');
    if (i.buildingHeightM > maxHeightM) issues.push(`On this road the building can be at most ${maxHeightM} m high.`);
    if (i.dwellings > maxDwellings) issues.push(`On this road at most ${maxDwellings} homes are allowed.`);
    if (i.commercialSqm > maxCommercialSqm) {
      issues.push(
        maxCommercialSqm === 0
          ? 'Commercial space is not listed as allowed here.'
          : `At most ${maxCommercialSqm} sq m of commercial space is allowed.`,
      );
    }
  } else {
    if (i.roadWidthM < 9) {
      issues.push('More than 16 homes, 300 sq m commercial or 12 m height needs a road at least 9.0 m wide.');
    }
    if (i.buildingHeightM > 18.3) {
      issues.push('Above 18.30 m the high rise rules (rule 39) apply, which this check does not cover.');
    }
  }

  const frontM =
    i.area === 'ews' && category === 'small' ? 1
    : i.area === 'continuous' && category === 'small' ? 1.5
    : frontSetback(i.roadWidthM, category);

  let sideM = 0;
  let rearM = 0;
  let sides: 0 | 1 | 2 = 0;
  let note: string | null = null;
  const h = i.buildingHeightM;
  // Large EWS buildings have no column of their own in 35(1)(b): use the general one.
  if (i.area === 'other' || (i.area === 'ews' && category === 'large')) {
    if (category === 'small') {
      sideM = h <= 7 ? 1 : 1.5;
      rearM = h <= 7 ? 0 : 1.5;
      if (i.plotWidthM == null) {
        sides = 2;
        note = 'Assumes a plot more than 9 m wide. Narrower plots need less at the sides: enter the plot width.';
      } else if (i.plotWidthM > 9) {
        sides = 2;
      } else {
        sides = 1;
        if (h > 7 && i.plotWidthM <= 6) sideM = 1;
      }
    } else {
      sideM = h <= 7 ? 1 : h <= 12 ? 1.5 : h <= 16 ? 2.5 : 3;
      rearM = sideM;
      sides = 2;
    }
  }

  let footprintSqm: number | null = null;
  let floorsToUseFsi: number | null = null;
  const maxFloorAreaSqm = round2(i.plotAreaSqm * FSI);
  if (i.plotWidthM != null && i.plotDepthM != null) {
    const w = i.plotWidthM - sideM * sides;
    const d = i.plotDepthM - frontM - rearM;
    footprintSqm = w > 0 && d > 0 ? round2(Math.min(w * d, i.plotAreaSqm)) : 0;
    if (footprintSqm === 0) issues.push('The setbacks leave no space to build on this plot.');
    else floorsToUseFsi = Math.ceil(maxFloorAreaSqm / footprintSqm);
  }

  // Rule 49: extra FSI against payment, by road width.
  const percent = i.roadWidthM >= 18 ? 50 : i.roadWidthM >= 12 ? 40 : i.roadWidthM >= 9 ? 30 : 0;
  const extra = round2((maxFloorAreaSqm * percent) / 100);
  return {
    allowed: issues.length === 0,
    issues,
    category,
    rule: category === 'small' ? 'Rule 35(1)(a), pages 40–41' : 'Rule 35(1)(b), page 42',
    maxHeightM,
    maxFloors,
    maxDwellings,
    maxCommercialSqm,
    fsi: FSI,
    maxFloorAreaSqm,
    premium: percent
      ? {
          percent,
          extraFloorAreaSqm: extra,
          charge: i.guidelinePerSqm != null ? round2(extra * i.guidelinePerSqm * 0.5) : null,
        }
      : null,
    setbacks: { frontM, rearM, sideM, sides, note },
    footprintSqm,
    floorsToUseFsi,
    notice: RULES_NOTICE,
  };
}
