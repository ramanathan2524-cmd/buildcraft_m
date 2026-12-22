export const AREA_UNITS = ['sqft', 'sqm', 'cent', 'ground', 'acre', 'hectare'] as const;
export type AreaUnit = (typeof AREA_UNITS)[number];

/** Exact square metres per unit (1 ft = 0.3048 m; cent = 435.6 sq ft; ground = 2400 sq ft). */
export const SQM_PER_UNIT: Record<AreaUnit, number> = {
  sqft: 0.09290304,
  sqm: 1,
  cent: 40.468564224,
  ground: 222.967296,
  acre: 4046.8564224,
  hectare: 10000,
};

export const toSqm = (value: number, unit: AreaUnit): number => value * SQM_PER_UNIT[unit];

/** Generous box around Tamil Nadu & Puducherry: catches swapped lat/lng and wrong projections. */
export const TN_BOUNDS = { west: 76.0, south: 7.9, east: 80.6, north: 13.7 };
const MAX_POINTS = 2000;

export type PlotGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

/** Returns the error to show the user, or null when the outline is usable. */
export function geometryError(g: unknown): string | null {
  const geo = g as { type?: unknown; coordinates?: unknown } | null;
  if (!geo || (geo.type !== 'Polygon' && geo.type !== 'MultiPolygon') || !Array.isArray(geo.coordinates)) {
    return 'The plot outline must be a Polygon or MultiPolygon';
  }
  const polygons = (geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates) as unknown[];
  if (polygons.length === 0) return 'The plot outline is empty';
  let points = 0;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || polygon.length === 0) return 'The plot outline is empty';
    for (const ring of polygon as unknown[]) {
      if (!Array.isArray(ring) || ring.length < 4) return 'A plot outline needs at least 3 corners';
      points += ring.length;
      if (points > MAX_POINTS) return `A plot outline can have at most ${MAX_POINTS} points`;
      for (const pt of ring as unknown[]) {
        if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          return 'The plot outline has an invalid point';
        }
        if (!inTamilNadu(pt[0] as number, pt[1] as number)) {
          return 'The plot is outside Tamil Nadu. Points must be [longitude, latitude].';
        }
      }
      const first = ring[0] as number[];
      const last = ring[ring.length - 1] as number[];
      if (first[0] !== last[0] || first[1] !== last[1]) return 'The plot outline must end where it starts';
    }
  }
  return null;
}

export function inTamilNadu(lng: number, lat: number): boolean {
  return lng >= TN_BOUNDS.west && lng <= TN_BOUNDS.east && lat >= TN_BOUNDS.south && lat <= TN_BOUNDS.north;
}
