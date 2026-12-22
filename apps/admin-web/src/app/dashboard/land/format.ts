import type { AreaUnit, Plot } from '@/lib/api';

export const SQM: Record<AreaUnit, number> = {
  sqft: 0.09290304, cent: 40.468564224, ground: 222.967296, sqm: 1, acre: 4046.8564224, hectare: 10000,
};
export const UNIT_LABEL: Record<AreaUnit, string> = {
  sqft: 'sq ft', cent: 'cent', ground: 'ground', sqm: 'sq m', acre: 'acre', hectare: 'hectare',
};
export const LAND_USES: Record<string, string> = {
  residential: 'Residential', commercial: 'Commercial', industrial: 'Industrial',
  agricultural: 'Agricultural', institutional: 'Institutional', other: 'Other',
};
export const OWNER_TYPES: Record<string, string> = {
  private: 'Private person', company: 'Company', government: 'Government', temple_trust: 'Temple or trust', unknown: 'Not known',
};
export const STATUS: Record<string, string> = { unverified: 'Not verified', verified: 'Verified', disputed: 'Disputed' };

const num = (n: number, digits = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: digits });
export const area = (sqm: number) => `${num(sqm / SQM.sqft)} sq ft`;
export const areaLong = (sqm: number) =>
  `${num(sqm / SQM.sqft)} sq ft · ${num(sqm / SQM.cent, 2)} cent · ${num(sqm / SQM.ground, 2)} ground`;
export const sqm = (n: number) => `${num(n, 1)} sq m (${num(n / SQM.sqft)} sq ft)`;

export function rupees(value: number | string): string {
  const n = Number(value);
  if (n >= 1e7) return `₹${num(n / 1e7, 2)} crore`;
  if (n >= 1e5) return `₹${num(n / 1e5, 2)} lakh`;
  return `₹${num(n, 2)}`;
}
export const surveyNo = (p: Pick<Plot, 'survey_no' | 'subdivision_no'>) =>
  p.subdivision_no ? `${p.survey_no}/${p.subdivision_no}` : p.survey_no;
export const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
