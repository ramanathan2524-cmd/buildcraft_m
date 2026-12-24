export const PROPERTY_PAPERS = [
  'Patta', 'Sale deed and older deeds', 'Encumbrance certificate (EC)', 'FMB sketch', 'Approved layout or plan', 'Property tax receipt', 'Site measured on the ground',
];

export interface Priced { id: string; kind: string; district: string; village: string; asking_price: number | null; extent_sqm: number | null }
const place = (p: Priced) => `${p.kind}|${p.district.trim().toLowerCase()}|${p.village.trim().toLowerCase()}`;
const rate = (p: Priced) => (p.asking_price && p.extent_sqm ? p.asking_price / p.extent_sqm : null);

/** Asking price per sq m, and the average of the others of the same kind in the same place (needs two or more). */
export function comparePrices(all: Priced[]): Map<string, { perSqm: number | null; othersPerSqm: number | null; others: number }> {
  const places = new Map<string, { id: string; rate: number }[]>();
  for (const p of all) {
    const r = rate(p);
    if (r !== null) places.set(place(p), [...(places.get(place(p)) ?? []), { id: p.id, rate: r }]);
  }
  return new Map(all.map((p) => {
    const others = (places.get(place(p)) ?? []).filter((o) => o.id !== p.id);
    return [p.id, { perSqm: rate(p), others: others.length, othersPerSqm: others.length >= 2 ? others.reduce((s, o) => s + o.rate, 0) / others.length : null }];
  }));
}
