import { checkFeasibility, type BuildingArea } from '../land/building-rules.util';
import { authority, type City } from './cities';

/**
 * Checks a finished design against the Tamil Nadu Combined Development and
 * Building Rules, 2019 (TNCDBR), as published in February 2019.
 *
 * Changes made since are known only from press reports, not from the government
 * orders. A design that depends on one is marked "confirm", never "ok".
 *   - March 2024: 12 m became 14 m, 9 m became 10 m; completion certificate
 *     exemption widened to 8 homes / 14 m. Non high rise limit 18.30 to 19.50 m.
 *   - G.O. 219, 3 December 2026: wider self-certification limits.
 */
export type FloorUse = 'homes' | 'shops' | 'parking' | 'basement';
export interface PlanFloor { name: string; use: FloorUse; areaSqm: number }
export interface PlanInput {
  city: string;
  areaType: BuildingArea;
  plotAreaSqm: number;
  plotWidthM?: number;
  plotDepthM?: number;
  roadWidthM: number;
  heightM: number;
  homes: number;
  floors: PlanFloor[];
  frontM?: number;
  rearM?: number;
  leftM?: number;
  rightM?: number;
  cars: number;
  twoWheelers: number;
  hasSewer: boolean;
  guidelinePerSqm?: number;
  quality: 'basic' | 'standard' | 'premium';
  lifts: number;
  compoundWall: boolean;
  /** Time and money. They change the payment plan, not the cost. */
  startMonth?: string;
  months?: number;
  ownMoney?: number;
  loanRatePct?: number;
  loanYears?: number;
}

/** ok: meets the rule. fix: breaks it. confirm: needs a person to check. include: must be part of the design. */
export type CheckStatus = 'ok' | 'fix' | 'confirm' | 'include';
export interface RuleCheck { key: string; title: string; status: CheckStatus; detail: string; rule: string }

export interface PlanRules {
  verdict: 'ok' | 'fix' | 'confirm';
  authority: string;
  category: 'small' | 'large' | 'high_rise';
  checks: RuleCheck[];
  siteChecks: string[];
  areas: { homesSqm: number; shopsSqm: number; parkingSqm: number; basementSqm: number; countedSqm: number; builtUpSqm: number };
  fsi: { used: number; normal: number; maxFloorAreaSqm: number };
  parking: { cars: number; twoWheelers: number };
  premium: { extraSqm: number; charge: number | null } | null;
  shelterCharge: { charge: number | null } | null;
  selfCertification: boolean;
  needs: { solarKw: number; septicTank: boolean; sewagePlant: boolean };
  notice: string;
}

export const SQFT = 0.09290304;
export const PLAN_NOTICE =
  'Checked against the Tamil Nadu Combined Development and Building Rules as published in February 2019. ' +
  'Some limits have changed since. Confirm with the planning authority before you submit or build.';

// Areas typed in sq ft arrive as rounded sq m, so allow a hair of slack.
const over = (value: number, limit: number): boolean => value > limit + 0.01;
const under = (value: number, limit: number): boolean => value < limit - 0.0001;
const n = (v: number, d = 0): string => v.toLocaleString('en-IN', { maximumFractionDigits: d });
const area = (sqm: number): string => `${n(sqm / SQFT)} sq ft`;
const len = (m: number): string => `${n(m, 2)} m (${n(m / 0.3048, 1)} ft)`;
const r2 = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
const homesText = (k: number): string => `${k} home${k === 1 ? '' : 's'}`;

/** Annexure IV, part I (1) and (2). Column A: corporations and municipalities. Column B: panchayats. */
export function parkingNeeded(homes: number, homesSqm: number, shopsSqm: number, city: City): { cars: number; twoWheelers: number } {
  const panchayat = city.body === 'town_panchayat' || city.body === 'village_panchayat';
  const [none, bikeOnly, shared] = panchayat ? [50, 75, 100] : [25, 50, 75];
  let cars = 0;
  let twoWheelers = 0;
  if (homes > 0) {
    const each = homesSqm / homes;
    if (over(each, shared)) cars = Math.ceil(homesSqm / shared - 1e-6);
    else if (over(each, bikeOnly)) { cars = Math.ceil(homes / 2); twoWheelers = homes; }
    else if (over(each, none)) twoWheelers = homes;
    if (homes > 6) {
      cars += Math.round(cars * 0.1);
      twoWheelers += Math.round(twoWheelers * 0.1);
    }
  }
  const step = panchayat ? 75 : 50;
  if (over(shopsSqm, step)) {
    const spaces = Math.ceil((shopsSqm - step) / step - 1e-6);
    cars += spaces;
    twoWheelers += spaces;
  }
  return { cars, twoWheelers };
}

export function checkPlan(i: PlanInput, city: City): PlanRules {
  const sum = (use: FloorUse): number => i.floors.filter((f) => f.use === use).reduce((s, f) => s + f.areaSqm, 0);
  const homesSqm = sum('homes');
  const shopsSqm = sum('shops');
  const parkingSqm = sum('parking');
  const basementSqm = sum('basement');
  const counted = homesSqm + shopsSqm;
  const above = i.floors.filter((f) => f.use !== 'basement');
  const stilt = above[0]?.use === 'parking';
  const checks: RuleCheck[] = [];
  const add = (key: string, title: string, status: CheckStatus, detail: string, rule: string): void => {
    checks.push({ key, title, status, detail, rule });
  };

  const highRise = i.heightM > 19.5;
  const fitsSmall = i.homes <= 16 && !over(shopsSqm, 300);
  // 12 to 14 m on a narrow road is only possible under the reported 2024 change.
  const reportedHeight = !highRise && fitsSmall && i.heightM > 12 && i.heightM <= 14 && i.roadWidthM < 9;
  const base = checkFeasibility({
    plotAreaSqm: i.plotAreaSqm, roadWidthM: i.roadWidthM, dwellings: i.homes, commercialSqm: Math.min(shopsSqm, fitsSmall ? 300 : shopsSqm),
    buildingHeightM: reportedHeight ? 12 : Math.min(i.heightM, 18.3), area: i.areaType,
    plotWidthM: i.plotWidthM, plotDepthM: i.plotDepthM,
  });
  const category = highRise ? 'high_rise' : base.category;
  const rule35 = category === 'small' ? 'Rule 35(1)(a)' : 'Rule 35(1)(b)';
  const mainRule = highRise ? 'Rule 39' : rule35;

  if (city.hill) {
    add('hill', 'Hill station', 'confirm', 'Separate hill station building rules apply here, with their own height and area limits. The checks below may not hold.', 'Annexure XVII');
  }

  // Road
  const minRoad = highRise ? 12 : category === 'large' ? 9 : 3;
  add('road', 'Road width', under(i.roadWidthM, minRoad) ? 'fix' : 'ok',
    `The road is ${len(i.roadWidthM)} wide. This building needs at least ${len(minRoad)}.`, mainRule);
  if (i.heightM > 12 && !reportedHeight) {
    const city250 = city.cma || city.body === 'corporation';
    const run = highRise ? (city250 ? 500 : 250) : city250 ? 250 : 100;
    add('road-length', 'Length of the wide road', 'confirm', `The road must keep that width for ${run} m along the approach to the site.`, `${mainRule}, explanation 1`);
  }

  // Height
  const levels = above.length;
  if (highRise) {
    add('height', 'Height', 'confirm', `At ${len(i.heightM)} this is a high rise building. It needs CMDA or DTCP approval, a fire service clearance and a structural review.`, 'Rule 39');
  } else if (category === 'small') {
    const max = base.maxHeightM;
    const reported = max === 9 ? 10 : 14;
    const maxLevels = (max === 9 ? 2 : 3) + (stilt ? 1 : 0);
    if (levels > maxLevels) {
      add('height', 'Height and floors', 'fix', `${levels} floors above ground. This road allows ${base.maxFloors}.`, rule35);
    } else if (i.heightM <= max) {
      add('height', 'Height and floors', 'ok', `${len(i.heightM)}, within the ${max} m limit (${base.maxFloors}).`, rule35);
    } else if (i.heightM <= reported) {
      add('height', 'Height and floors', 'confirm', `${len(i.heightM)} is above the ${max} m limit in the 2019 rules. A 2024 change is reported to allow ${reported} m.`, rule35);
    } else {
      add('height', 'Height and floors', 'fix', `${len(i.heightM)} is too high. This road allows ${len(max)} (${base.maxFloors}).`, rule35);
    }
  } else {
    add('height', 'Height', i.heightM <= 18.3 ? 'ok' : 'confirm',
      i.heightM <= 18.3 ? `${len(i.heightM)}, within the 18.3 m limit for buildings that are not high rise.`
        : `${len(i.heightM)} is above the 18.3 m limit in the 2019 rules. A later change is reported to allow 19.5 m before high rise rules apply.`, rule35);
  }

  // Homes and shops on this road
  if (category === 'small') {
    if (i.homes > 0) add('homes', 'Number of homes', i.homes > base.maxDwellings! ? 'fix' : 'ok', `${homesText(i.homes)}. This road allows ${base.maxDwellings}.`, rule35);
    if (shopsSqm > 0) {
      const max = base.maxCommercialSqm!;
      add('shops', 'Shop space', over(shopsSqm, max) ? 'fix' : 'ok',
        max === 0 ? 'Shops are not listed as allowed on this plot.' : `${area(shopsSqm)}. Up to ${area(max)} is allowed.`, rule35);
    }
  }

  // FSI
  const normal = highRise ? (i.roadWidthM >= 18 ? 3.25 : i.roadWidthM >= 15 ? 2.5 : 2) : base.fsi;
  const maxFloor = i.plotAreaSqm * normal;
  const used = counted / i.plotAreaSqm;
  const percent = i.roadWidthM >= 18 ? 50 : i.roadWidthM >= 12 ? 40 : i.roadWidthM >= 9 ? 30 : 0;
  let premium: PlanRules['premium'] = null;
  if (!over(counted, maxFloor)) {
    add('fsi', 'Floor area (FSI)', 'ok', `Uses FSI ${n(used, 2)} of ${normal}. ${area(maxFloor - counted)} is still free.`, mainRule);
  } else if (!over(counted, maxFloor * (1 + percent / 100))) {
    const extraSqm = r2(counted - maxFloor);
    premium = { extraSqm, charge: i.guidelinePerSqm ? r2(extraSqm * i.guidelinePerSqm * (highRise ? 0.4 : 0.5)) : null };
    add('fsi', 'Floor area (FSI)', 'confirm', `Uses FSI ${n(used, 2)}, above the normal ${normal}. The extra ${area(extraSqm)} can be bought as premium FSI on this road.`, 'Rule 49');
  } else {
    add('fsi', 'Floor area (FSI)', 'fix',
      `Uses FSI ${n(used, 2)}. The normal limit is ${normal}${percent ? `, or ${n(normal * (1 + percent / 100), 2)} with paid premium FSI` : ''}. Remove about ${area(counted - maxFloor * (1 + percent / 100))}.`, mainRule);
  }

  // Setbacks and footprint
  const all = highRise ? Math.min(20, 7 + (i.heightM > 30 ? Math.ceil((i.heightM - 30) / 6 - 1e-9) : 0)) : 0;
  const s = highRise ? { frontM: all, rearM: all, sideM: all, sides: 2 as const, note: null } : base.setbacks;
  const gap = (m: number): string => (m === 0 ? 'none' : len(m));
  const need = `front ${gap(s.frontM)}, rear ${gap(s.rearM)}, ${s.sides === 0 ? 'none at the sides' : `${len(s.sideM)} on ${s.sides === 2 ? 'both sides' : 'one side'}`}`;
  const short: string[] = [];
  const missing: string[] = [];
  const least = (label: string, given: number | undefined, min: number): void => {
    if (min === 0) return;
    if (given == null) missing.push(label);
    else if (under(given, min)) short.push(`${label} is ${len(given)}, needs ${len(min)}`);
  };
  least('front', i.frontM, s.frontM);
  least('rear', i.rearM, s.rearM);
  if (s.sides === 2) { least('left', i.leftM, s.sideM); least('right', i.rightM, s.sideM); }
  else if (s.sides === 1) least('one side', i.leftM == null && i.rightM == null ? undefined : Math.max(i.leftM ?? 0, i.rightM ?? 0), s.sideM);
  // 30 ft is 9.14 m, just over the line where the front gap doubles.
  const nearLine = category === 'small' && i.areaType === 'other' && i.roadWidthM > 9 && i.roadWidthM <= 9.2
    && (i.frontM == null || under(i.frontM, s.frontM));
  const note = `${s.note ? ` ${s.note}` : ''}${nearLine ? ' Measure the road: at 9 m (29.5 ft) or less the front needs only 1.5 m.' : ''}`;
  if (short.length) add('setbacks', 'Open space around the building', 'fix', `Too little: ${short.join('; ')}.${note}`, mainRule);
  else if (missing.length) add('setbacks', 'Open space around the building', 'include', `Leave at least: ${need}. Enter your distances to check them.${note}`, mainRule);
  else add('setbacks', 'Open space around the building', 'ok', `Meets the minimum: ${need}.${note}`, mainRule);

  const largest = Math.max(0, ...above.map((f) => f.areaSqm));
  if (i.plotWidthM && i.plotDepthM) {
    const measured = i.plotWidthM * i.plotDepthM;
    if (Math.abs(measured - i.plotAreaSqm) / i.plotAreaSqm > 0.1) {
      add('plot-size', 'Plot size', 'confirm', `Width times depth gives ${area(measured)}, but the plot area is ${area(i.plotAreaSqm)}. The smaller of the patta and the deed counts.`, 'Rule 35, explanation 1');
    }
    const room = Math.max(0, i.plotWidthM - s.sideM * s.sides) * Math.max(0, i.plotDepthM - s.frontM - s.rearM);
    add('footprint', 'Building fits the plot', over(largest, room) ? 'fix' : 'ok',
      `The largest floor is ${area(largest)}. The open space leaves room for ${area(room)}.`, mainRule);
  } else if (over(largest, i.plotAreaSqm)) {
    add('footprint', 'Building fits the plot', 'fix', 'The largest floor is bigger than the plot.', mainRule);
  }
  if (highRise) {
    const cover = (largest / i.plotAreaSqm) * 100;
    add('coverage', 'Ground covered', cover > 50 ? 'fix' : 'ok', `${n(cover)}% of the plot. High rise buildings may cover 50%.`, 'Rule 39');
  }

  // Parking
  const parking = parkingNeeded(i.homes, homesSqm, shopsSqm, city);
  const enough = i.cars >= parking.cars && i.twoWheelers >= parking.twoWheelers;
  add('parking', 'Parking', enough ? 'ok' : 'fix',
    `Needs ${parking.cars} car and ${parking.twoWheelers} two-wheeler spaces. The design has ${i.cars} and ${i.twoWheelers}.${i.homes > 1 ? ' Uses the average home size.' : ''}`, 'Annexure IV');

  // Things the design has to contain
  add('rainwater', 'Rainwater harvesting', 'include', 'Lead roof water to a sump, well or recharge pit, and show it on the plan.', 'Annexure XXII');
  const solar = highRise || i.homes > 16 || over(shopsSqm, 300);
  const roof = above.at(-1)?.areaSqm ?? 0;
  if (solar) add('solar', 'Solar panels', 'include', `Keep a third of the roof, about ${area(roof / 3)}, for solar panels.`, 'Rule 44(2)');
  if (highRise || (i.homes === 1 && shopsSqm === 0 && over(homesSqm, 150))) {
    add('solar-water', 'Solar water heating', 'include', 'If the building has a hot water system, provide a solar heater, roof space and an insulated pipe.', 'Rule 44(1)');
  }
  const sewagePlant = !i.hasSewer && (i.homes > 50 || over(shopsSqm, 2500));
  const septicTank = !i.hasSewer && !sewagePlant;
  if (sewagePlant) add('sewage', 'Sewage', 'include', 'With no public sewer, a sewage treatment plant is needed on site.', highRise ? 'Rule 39' : 'Rule 35(15)');
  else if (septicTank) add('sewage', 'Sewage', 'include', 'With no public sewer, provide a septic tank with an up-flow filter.', highRise ? 'Rule 39' : 'Rule 35(15)');
  if (over(counted, 900)) add('electrical', 'Electrical room', 'include', 'Floor area above 900 sq m needs a ground level room or open space for the transformer.', 'Rule 35(11)');
  if (i.homes > 100) add('waste', 'Waste storage', 'include', 'More than 100 homes need a closed waste store near the road.', 'Rule 35(17)');
  if (over(i.plotAreaSqm, 3000)) {
    add('open-space', 'Public open space', 'include', over(i.plotAreaSqm, 10000)
      ? 'Plots above 10,000 sq m must hand over 10% of the area, without roads, as a park.'
      : 'Plots of 3,000 to 10,000 sq m must set aside 10% of the area, without roads, or pay its guideline value.', 'Rule 41');
  }
  let shelterCharge: PlanRules['shelterCharge'] = null;
  if (over(counted, 4000)) {
    shelterCharge = { charge: i.guidelinePerSqm ? r2((counted - 4000) * i.guidelinePerSqm * 0.01) : null };
    add('shelter', 'Shelter charge', 'include', 'Floor area above 4,000 sq m needs 10% small homes for lower income families, or a shelter charge.', 'Rule 34');
  }
  add('rooms', 'Room sizes', 'include', 'Living rooms and bedrooms: at least 7.5 sq m, 2.4 m wide and 2.75 m high. Kitchens: 5 sq m and 1.8 m wide with a separate dining area.', 'Rule 52');
  add('stairs', 'Stairs', 'include', shopsSqm > 0
    ? 'Shops and offices: at least 1.5 m wide, steps no higher than 150 mm and at least 300 mm deep.'
    : `At least ${i.homes > 1 ? '0.9' : '0.75'} m wide, steps no higher than 190 mm and at least 250 mm deep.`, 'Rule 52(17)');

  // Paperwork
  const plotSqft = i.plotAreaSqm / SQFT;
  const floorSqft = counted / SQFT;
  const homesOnly = i.homes > 0 && shopsSqm === 0;
  const selfCertification = !city.hill && (homesOnly
    ? !over(plotSqft, 2500) && !over(floorSqft, 5000) && i.homes <= 6 && i.heightM <= 14 && levels <= (stilt ? 4 : 3)
    : i.homes === 0 && shopsSqm > 0 && !over(plotSqft, 2000) && !over(floorSqft, 1500) && i.heightM <= 7 && levels <= (stilt ? 2 : 1));
  add('approval', 'How to get approval', selfCertification ? 'confirm' : 'include', selfCertification
    ? 'Looks small enough for self-certification under the limits reported in December 2026. Confirm on the state single window portal.'
    : `Apply for planning permission from ${authority(city)}, and a building permit from the local body.`, selfCertification ? 'G.O. 219 (as reported)' : 'Rule 5');
  if (homesOnly && i.homes <= 3 && i.heightM <= 12 && !over(counted, 750)) {
    add('completion', 'Completion certificate', 'ok', 'Not needed for a small home before you ask for power, water and sewer connections.', 'Rule 20');
  } else if (homesOnly && i.homes <= 8 && i.heightM <= 14) {
    add('completion', 'Completion certificate', 'confirm', 'A 2024 change is reported to exempt up to 8 homes and 14 m. Without it you need the certificate before service connections.', 'Rule 20');
  } else {
    add('completion', 'Completion certificate', 'include', 'You need it before permanent power, water and sewer connections.', 'Rule 20');
  }

  const siteChecks = [
    'Within 30 m of a railway boundary: get railway clearance.',
    'Power lines over or beside the plot: keep the safe distance and get a no objection certificate.',
    'Within 500 m of a live quarry or crusher: building is not allowed.',
    'Near a river: a 15 m gap is reported under the December 2026 change.',
    'Near a protected monument: get clearance from the archaeology department.',
    ...(i.heightM >= 30 ? ['Within 20 km of an airport: buildings of 30 m or more need aviation clearance.'] : []),
    ...(city.coastal ? ['Near the sea or a creek: coastal zone (CRZ) limits may apply.'] : []),
    ...(city.metro ? ['Within 500 m of a metro line: premium FSI is charged at half the normal rate.'] : []),
    ...(city.cma && highRise ? ['High rise is not allowed on the Island Grounds, in the southern coastal aquifer area or in the Redhills catchment.'] : []),
  ];
  const has = (status: CheckStatus): boolean => checks.some((x) => x.status === status);
  return {
    verdict: has('fix') ? 'fix' : has('confirm') ? 'confirm' : 'ok',
    authority: authority(city),
    category, checks, siteChecks,
    areas: { homesSqm, shopsSqm, parkingSqm, basementSqm, countedSqm: counted, builtUpSqm: counted + parkingSqm + basementSqm },
    fsi: { used: r2(used), normal, maxFloorAreaSqm: r2(maxFloor) },
    parking, premium, shelterCharge, selfCertification,
    needs: { solarKw: solar ? Math.max(1, Math.floor(roof / 3 / 10)) : 0, septicTank, sewagePlant },
    notice: PLAN_NOTICE,
  };
}
