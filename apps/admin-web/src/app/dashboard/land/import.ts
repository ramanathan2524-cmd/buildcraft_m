/** Parse CSV text (quotes, commas and line breaks inside quotes) into rows keyed by header. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows[rows.length - 1].push(cell);
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [key(h), (r[i] ?? '').trim()])));
}

/** "Survey No", "survey_no" and "surveyNo" are the same column. */
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

const PLOT_FIELDS = ['label', 'district', 'taluk', 'village', 'street', 'surveyNo', 'subdivisionNo', 'pattaNo',
  'ownerName', 'ownerType', 'landUse', 'extentUnit', 'notes'];
const RATE_FIELDS = ['district', 'village', 'street', 'surveyNo', 'subdivisionNo', 'landUse', 'unit', 'effectiveFrom', 'sourceRef'];
export const PLOT_COLUMNS = [...PLOT_FIELDS.slice(0, 11), 'extent', 'extentUnit', 'lat', 'lng', 'notes'];
export const RATE_COLUMNS = ['district', 'village', 'street', 'surveyNo', 'subdivisionNo', 'landUse', 'rate', 'unit', 'effectiveFrom', 'sourceRef'];

function pick(row: Record<string, unknown>, text: string[], numbers: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of text) {
    const v = row[key(f)];
    if (v !== undefined && v !== null && String(v).trim() !== '') out[f] = String(v).trim();
  }
  for (const f of numbers) {
    const v = row[key(f)];
    if (v !== undefined && v !== null && String(v).trim() !== '') out[f] = Number(String(v).replace(/[,₹\s]/g, ''));
  }
  for (const f of ['landUse', 'ownerType', 'unit', 'extentUnit']) {
    if (out[f]) out[f] = String(out[f]).toLowerCase();
  }
  return out;
}

export function readPlots(name: string, text: string): Record<string, unknown>[] {
  if (/\.csv$/i.test(name)) return parseCsv(text).map((r) => pick(r, PLOT_FIELDS, ['extent', 'lat', 'lng']));
  let json: { features?: { geometry?: unknown; properties?: Record<string, unknown> | null }[] };
  try { json = JSON.parse(text); } catch { throw new Error('This file is not valid GeoJSON.'); }
  if (!Array.isArray(json.features)) throw new Error('The GeoJSON file has no features.');
  return json.features.map((f) => {
    const props = Object.fromEntries(Object.entries(f.properties ?? {}).map(([k, v]) => [key(k), v]));
    const row = pick(props, PLOT_FIELDS, ['extent', 'lat', 'lng']);
    const g = f.geometry as { type?: string; coordinates?: number[] } | null | undefined;
    if (g?.type === 'Point' && g.coordinates) [row.lng, row.lat] = g.coordinates;
    else if (g) row.geometry = g;
    return row;
  });
}

export function readRates(text: string): Record<string, unknown>[] {
  return parseCsv(text).map((r) => pick(r, RATE_FIELDS, ['rate']));
}

/** The API accepts at most 200 rows and about 100 KB per request. */
export function chunk<T>(rows: T[], maxRows = 200, maxBytes = 80_000): { from: number; rows: T[] }[] {
  const out: { from: number; rows: T[] }[] = [];
  let bytes = Infinity;
  const encoder = new TextEncoder();
  rows.forEach((r, i) => {
    const size = encoder.encode(JSON.stringify(r)).length + 1;
    if (bytes + size > maxBytes || out[out.length - 1].rows.length >= maxRows) { out.push({ from: i, rows: [] }); bytes = 0; }
    out[out.length - 1].rows.push(r);
    bytes += size;
  });
  return out;
}

export function downloadTemplate(name: string, columns: string[], example: string[]): void {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([`${columns.join(',')}\n${example.join(',')}\n`], { type: 'text/csv' }));
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
