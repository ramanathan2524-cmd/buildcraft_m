import type { BuildingInput, BuildingPlan, FloorUse } from '@/lib/api';

export const SQFT = 0.09290304;
export type LengthUnit = 'ft' | 'm';
const FT = 0.3048;
export interface FloorRow { name: string; use: FloorUse; sqft: string }
export interface Form {
  city: string; areaType: BuildingInput['areaType']; plotSqft: string; width: string; depth: string; road: string; height: string;
  homes: string; floors: FloorRow[]; front: string; rear: string; left: string; right: string; cars: string; twoWheelers: string;
  hasSewer: boolean; guideline: string; quality: BuildingInput['quality']; lifts: string; compoundWall: boolean;
  startMonth: string; months: string; ownMoney: string; loanRate: string; loanYears: string;
}
export const LENGTHS = ['width', 'depth', 'road', 'height', 'front', 'rear', 'left', 'right'] as const;
export const EMPTY: Form = {
  city: 'chennai', areaType: 'other', plotSqft: '2400', width: '40', depth: '60', road: '30', height: '23', homes: '1',
  floors: [{ name: 'Ground floor', use: 'homes', sqft: '1200' }, { name: 'First floor', use: 'homes', sqft: '1200' }],
  front: '10', rear: '5', left: '5', right: '5', cars: '3', twoWheelers: '0', hasSewer: true, guideline: '', quality: 'standard', lifts: '0', compoundWall: true,
  startMonth: '', months: '', ownMoney: '', loanRate: '', loanYears: '',
};
export const USES: Record<FloorUse, string> = { homes: 'Homes', shops: 'Shops or offices', parking: 'Parking', basement: 'Basement' };

const tidy = (n: number, digits = 2) => String(Number(n.toFixed(digits)));
const text = (n?: number) => (n == null ? '' : String(n));
const num = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? undefined : Number(s));

export function convertLengths(f: Form, to: LengthUnit): Form {
  const next = { ...f };
  for (const k of LENGTHS) {
    const v = num(f[k]);
    if (v != null) next[k] = tidy(to === 'm' ? v * FT : v / FT);
  }
  return next;
}

/** The API input, or the first thing that is missing. */
export function toInput(f: Form, unit: LengthUnit): { input: BuildingInput } | { missing: string } {
  const length = (s: string) => { const v = num(s); return v == null ? undefined : v * (unit === 'ft' ? FT : 1); };
  const plot = num(f.plotSqft);
  const road = length(f.road);
  const height = length(f.height);
  if (!plot || plot < 11) return { missing: 'Enter the plot area.' };
  if (!road || road < 0.5) return { missing: 'Enter the road width.' };
  if (!height || height < 2) return { missing: 'Enter the building height.' };
  const floors = f.floors.filter((r) => (num(r.sqft) ?? 0) >= 2).map((r) => ({ name: r.name.trim() || 'Floor', use: r.use, areaSqm: num(r.sqft)! * SQFT }));
  const homes = Math.trunc(num(f.homes) ?? 0);
  if (!floors.some((r) => r.use === 'homes' || r.use === 'shops')) return { missing: 'Enter the area of at least one floor of homes or shops.' };
  if (floors.some((r) => r.use === 'homes') && homes < 1) return { missing: 'Enter the number of homes.' };
  const guideline = num(f.guideline);
  const count = (s: string) => Math.max(0, Math.trunc(num(s) ?? 0));
  return { input: {
    city: f.city, areaType: f.areaType, plotAreaSqm: plot * SQFT, plotWidthM: length(f.width) || undefined, plotDepthM: length(f.depth) || undefined,
    roadWidthM: road, heightM: height, homes: floors.some((r) => r.use === 'homes') ? homes : 0, floors,
    frontM: length(f.front), rearM: length(f.rear), leftM: length(f.left), rightM: length(f.right),
    cars: count(f.cars), twoWheelers: count(f.twoWheelers), hasSewer: f.hasSewer, guidelinePerSqm: guideline ? guideline / SQFT : undefined,
    quality: f.quality, lifts: count(f.lifts), compoundWall: f.compoundWall,
    startMonth: f.startMonth || undefined, months: count(f.months) || undefined, ownMoney: num(f.ownMoney), loanRatePct: num(f.loanRate), loanYears: count(f.loanYears) || undefined,
  } };
}

export function fromPlan(p: BuildingPlan, unit: LengthUnit): Form {
  const i = p.input;
  const length = (m?: number) => (m == null ? '' : tidy(unit === 'ft' ? m / FT : m));
  return {
    city: i.city, areaType: i.areaType, plotSqft: tidy(i.plotAreaSqm / SQFT), width: length(i.plotWidthM), depth: length(i.plotDepthM), road: length(i.roadWidthM),
    height: length(i.heightM), homes: String(i.homes), floors: i.floors.map((r) => ({ name: r.name, use: r.use, sqft: tidy(r.areaSqm / SQFT) })),
    front: length(i.frontM), rear: length(i.rearM), left: length(i.leftM), right: length(i.rightM), cars: String(i.cars), twoWheelers: String(i.twoWheelers),
    hasSewer: i.hasSewer, guideline: i.guidelinePerSqm ? tidy(i.guidelinePerSqm * SQFT) : '', quality: i.quality, lifts: String(i.lifts), compoundWall: i.compoundWall,
    startMonth: i.startMonth ?? '', months: text(i.months), ownMoney: text(i.ownMoney), loanRate: text(i.loanRatePct), loanYears: text(i.loanYears),
  };
}

/** Best guess of the approving place from a plot's district and village. */
export function cityFor(place: string, district: string, keys: string[]): string {
  const text = place.toLowerCase();
  const d = district.toLowerCase().replace('trichy', 'tiruchirappalli');
  return keys.find((k) => text.includes(k)) ?? keys.find((k) => d === k) ?? (d === 'chennai' ? 'chennai' : 'village-panchayat');
}
