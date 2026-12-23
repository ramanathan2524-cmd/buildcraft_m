import type { City } from './cities';
import { SQFT, type PlanInput, type PlanRules } from './plan-rules.util';

/**
 * Budget cost of a design. Construction is priced per sq ft of floor, then split
 * into stages. Every rate below is a starting value for Chennai taken from 2026
 * public price guides or ordinary practice, not a quotation: each firm replaces
 * them with its own, per city.
 */
export const RATE_DEFS = [
  { key: 'basic', label: 'Basic finish', unit: 'sq ft', value: 2000, group: 'building', local: true },
  { key: 'standard', label: 'Standard finish', unit: 'sq ft', value: 2450, group: 'building', local: true },
  { key: 'premium', label: 'Premium finish', unit: 'sq ft', value: 3100, group: 'building', local: true },
  { key: 'parking', label: 'Covered or stilt parking', unit: 'sq ft', value: 1300, group: 'building', local: true },
  { key: 'basement', label: 'Basement', unit: 'sq ft', value: 2600, group: 'building', local: true },
  { key: 'lift', label: 'Lift', unit: 'each', value: 1000000, group: 'extras', local: false },
  { key: 'wall', label: 'Compound wall', unit: 'running m', value: 6500, group: 'extras', local: true },
  { key: 'rainwater', label: 'Water sump and rainwater harvesting', unit: 'building', value: 150000, group: 'extras', local: true },
  { key: 'septic', label: 'Septic tank', unit: 'building', value: 90000, group: 'extras', local: true },
  { key: 'solar', label: 'Solar panels', unit: 'kW', value: 60000, group: 'extras', local: false },
  { key: 'permit', label: 'Self-certification fee', unit: 'sq ft', value: 0, group: 'charges', local: false },
  { key: 'designPct', label: 'Design and supervision', unit: '%', value: 5, group: 'charges', local: false },
  { key: 'contingencyPct', label: 'Set aside for surprises', unit: '%', value: 5, group: 'charges', local: false },
  { key: 'gstPct', label: 'GST on construction, if not in your rates', unit: '%', value: 0, group: 'charges', local: false },
  { key: 'cement', label: 'Cement', unit: 'bag', value: 400, group: 'materials', local: false },
  { key: 'steel', label: 'Steel', unit: 'kg', value: 72, group: 'materials', local: false },
  { key: 'msand', label: 'M-sand', unit: 'cu ft', value: 61, group: 'materials', local: false },
  { key: 'psand', label: 'P-sand', unit: 'cu ft', value: 72, group: 'materials', local: false },
  { key: 'aggregate', label: 'Stone aggregate', unit: 'cu ft', value: 60, group: 'materials', local: false },
  { key: 'brick', label: 'Bricks', unit: 'brick', value: 10, group: 'materials', local: false },
] as const;
export type RateKey = (typeof RATE_DEFS)[number]['key'];
export type Rates = Record<RateKey, number>;

/** Share of the building cost by stage. Adds up to 100. */
export const STAGES = [
  ['Foundation and earthwork', 12],
  ['Columns, beams and slabs', 24],
  ['Walls and plastering', 16],
  ['Flooring and tiles', 11],
  ['Doors, windows and grills', 10],
  ['Plumbing and bathrooms', 9],
  ['Electrical', 8],
  ['Painting', 6],
  ['Waterproofing and site set-up', 4],
] as const;

/** Usual quantities per sq ft of floor. Steel and brick vary most with the structural design. */
const MATERIALS = [
  ['cement', 0.4, false], ['steel', 4, false], ['msand', 1, false], ['psand', 0.5, true], ['aggregate', 1.35, false], ['brick', 9, true],
] as const;

export interface CostLine { group: 'building' | 'extras' | 'charges'; label: string; unit: string; quantity: number; rate: number; amount: number }
export interface PlanCost {
  total: number;
  lowTotal: number;
  highTotal: number;
  perSqft: number;
  builtUpSqft: number;
  buildingTotal: number;
  extrasTotal: number;
  chargesTotal: number;
  lines: CostLine[];
  materials: { label: string; unit: string; quantity: number; rate: number; amount: number }[];
  notIncluded: string[];
}

export function defaultRates(city: City): Rates {
  const rates = Object.fromEntries(
    RATE_DEFS.map((d) => [d.key, d.local ? Math.round((d.value * city.costIndex) / 10) * 10 : d.value]),
  ) as Rates;
  rates.permit = city.feePerSqft ?? 0;
  return rates;
}

/** Estimates store four decimals, so quantities and rates are rounded before multiplying. */
const r4 = (v: number): number => Math.round((v + Number.EPSILON) * 1e4) / 1e4;

export function costPlan(i: PlanInput, rules: PlanRules, rates: Rates): PlanCost {
  const lines: CostLine[] = [];
  const add = (group: CostLine['group'], label: string, unit: string, quantity: number, rate: number): void => {
    const q = r4(quantity);
    const r = r4(rate);
    if (q > 0 && r > 0) lines.push({ group, label, unit, quantity: q, rate: r, amount: r4(q * r) });
  };
  const total = (group?: CostLine['group']): number => lines.filter((l) => !group || l.group === group).reduce((s, l) => s + l.amount, 0);
  const { areas, needs } = rules;
  const main = areas.countedSqm / SQFT;
  const parking = areas.parkingSqm / SQFT;
  const basement = areas.basementSqm / SQFT;

  for (const [label, percent] of STAGES) add('building', label, 'sq ft', main, (rates[i.quality] * percent) / 100);
  add('building', 'Covered or stilt parking', 'sq ft', parking, rates.parking);
  add('building', 'Basement', 'sq ft', basement, rates.basement);

  add('extras', 'Lift', 'each', i.lifts, rates.lift);
  if (i.compoundWall) {
    const perimeter = i.plotWidthM && i.plotDepthM ? 2 * (i.plotWidthM + i.plotDepthM) : 4 * Math.sqrt(i.plotAreaSqm);
    add('extras', 'Compound wall', 'running m', perimeter, rates.wall);
  }
  add('extras', 'Water sump and rainwater harvesting', 'building', 1, rates.rainwater);
  if (needs.septicTank) add('extras', 'Septic tank', 'building', 1, rates.septic);
  add('extras', 'Solar panels', 'kW', needs.solarKw, rates.solar);

  const construction = total();
  const homesOnly = areas.shopsSqm === 0;
  const flatFee = rules.selfCertification && homesOnly && rates.permit > 0;
  if (flatFee) add('charges', 'Self-certification fee', 'sq ft', main, rates.permit);
  else add('charges', 'Plan scrutiny fee (Rule 7)', 'sq m', areas.builtUpSqm, 2);
  add('charges', 'Premium FSI', 'lump sum', 1, rules.premium?.charge ?? 0);
  add('charges', 'Shelter charge', 'lump sum', 1, rules.shelterCharge?.charge ?? 0);
  add('charges', 'Design and supervision', 'lump sum', 1, (construction * rates.designPct) / 100);
  add('charges', 'GST on construction', 'lump sum', 1, (construction * rates.gstPct) / 100);
  add('charges', 'Set aside for surprises', 'lump sum', 1, (construction * rates.contingencyPct) / 100);

  const notIncluded = ['Land, stamp duty and loan interest', 'Furniture, modular kitchen and appliances', 'Power, water and sewer connection charges'];
  if (!flatFee) notIncluded.unshift('Development, infrastructure and labour welfare charges: ask the planning authority');
  if (rules.premium && rules.premium.charge == null) notIncluded.unshift('Premium FSI charge: enter the guideline value to price it');
  if (rules.shelterCharge && rules.shelterCharge.charge == null) notIncluded.unshift('Shelter charge: enter the guideline value to price it');
  if (needs.sewagePlant) notIncluded.unshift('Sewage treatment plant: get a quote for this size');
  if (rates.gstPct === 0) notIncluded.push('GST, unless your rates already include it');

  const grand = total();
  const builtUpSqft = areas.builtUpSqm / SQFT;
  return {
    total: grand,
    // Early budgets from per sq ft rates are commonly 10 to 15% out either way.
    lowTotal: grand * 0.9,
    highTotal: grand * 1.15,
    perSqft: builtUpSqft ? grand / builtUpSqft : 0,
    builtUpSqft,
    buildingTotal: total('building'), extrasTotal: total('extras'), chargesTotal: total('charges'),
    lines,
    materials: MATERIALS.map(([key, perSqft, wallsOnly]) => {
      const def = RATE_DEFS.find((d) => d.key === key)!;
      const quantity = Math.ceil((wallsOnly ? main : builtUpSqft) * perSqft - 1e-6);
      return { label: def.label, unit: def.unit, quantity, rate: rates[key], amount: quantity * rates[key] };
    }),
    notIncluded,
  };
}
