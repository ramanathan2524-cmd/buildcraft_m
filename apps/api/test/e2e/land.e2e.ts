/**
 * HTTP e2e for the land register: plots, owner-name privacy, guideline value
 * matching, import, verification reset, building-rule checks, project sites,
 * and tenant / permission isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const d = process.env.DATABASE_URL ? describe : describe.skip;
const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';
const GLOBEX_PROJECT = 'bbbb0003-0000-0000-0000-000000000001';

interface Plot {
  id: string; survey_no: string; owner_name: string | null; owner_hidden: boolean; extent_sqm: number;
  drawn_area_sqm: number | null; lat: number | null; guideline_value: string | null; guideline_match: string | null;
  record_status: string; version: number;
}
const square = (lng: number, lat: number, s = 0.0002) => ({
  type: 'Polygon',
  coordinates: [[[lng, lat], [lng + s, lat], [lng + s, lat + s], [lng, lat + s], [lng, lat]]],
});

d('HTTP e2e — land register', () => {
  let h: E2EHarness;
  let owner: string;
  let engineer: string;
  beforeAll(async () => {
    h = await createHarness();
    owner = await h.token(OWNER);
    engineer = await h.token(ENGINEER);
  });
  afterAll(async () => { await h?.close(); });

  const json = async <T>(r: Response) => ((await r.json()) as { data: T }).data;
  const send = (tok: string, method: string, path: string, body?: object, org = ACME) =>
    h.call(`/land${path}`, { tok, org, method, body });
  const base = { district: 'Chennai', taluk: 'Guindy', village: 'Testpuram', street: 'First Street' };
  const create = async (body: object) => {
    const res = await send(owner, 'POST', '/parcels', { ...base, ...body });
    expect(res.status).toBe(201);
    return json<Plot>(res);
  };

  it('adds a plot, converts the extent and measures the drawing', async () => {
    const p = await create({
      surveyNo: '12', subdivisionNo: '1A', ownerName: 'Test Owner', extent: 1, extentUnit: 'ground', geometry: square(80.22, 13.0),
    });
    expect(p.extent_sqm).toBeCloseTo(222.9673, 3);
    expect(p.drawn_area_sqm).toBeGreaterThan(400);
    expect(p.lat).toBeCloseTo(13.0001, 4);
    expect(p.record_status).toBe('unverified');
    expect(p.guideline_value).toBeNull();
    const dup = await send(owner, 'POST', '/parcels', { ...base, village: 'TESTPURAM', surveyNo: '12', subdivisionNo: '1a', extent: 1, extentUnit: 'cent' });
    expect(dup.status).toBe(409);
  });

  it('hides owner names from people without land:owner, including through search', async () => {
    const mine = await json<{ parcels: Plot[] }>(await send(owner, 'GET', '/parcels?q=Test%20Owner'));
    expect(mine.parcels).toHaveLength(1);
    expect(mine.parcels[0].owner_name).toBe('Test Owner');
    const theirs = await json<{ parcels: Plot[] }>(await send(engineer, 'GET', '/parcels?q=Test%20Owner'));
    expect(theirs.parcels).toHaveLength(0);
    const bySurvey = await json<{ parcels: Plot[] }>(await send(engineer, 'GET', '/parcels?q=12/1A'));
    expect(bySurvey.parcels[0].owner_name).toBeNull();
    expect(bySurvey.parcels[0].owner_hidden).toBe(true);
  });

  it('enforces permissions and tenant isolation', async () => {
    expect((await send(engineer, 'POST', '/parcels', { ...base, surveyNo: '9', extent: 1, extentUnit: 'sqm' })).status).toBe(403);
    expect((await send(await h.token(CLIENT), 'GET', '/parcels')).status).toBe(403);
    const g = await h.token(GLOBEX_OWNER);
    const p = await create({ surveyNo: '77', extent: 100, extentUnit: 'sqm' });
    expect((await send(g, 'GET', `/parcels/${p.id}`, undefined, GLOBEX)).status).toBe(404);
    expect((await json<{ parcels: Plot[] }>(await send(g, 'GET', '/parcels', undefined, GLOBEX))).parcels).toHaveLength(0);
    expect((await send(owner, 'PATCH', `/parcels/${p.id}`, { projectId: GLOBEX_PROJECT })).status).toBe(400);
  });

  it('rejects bad outlines and places', async () => {
    const bad = (extra: object) => send(owner, 'POST', '/parcels', { ...base, surveyNo: 'bad', ...extra });
    expect((await bad({})).status).toBe(400); // no extent, no drawing
    expect((await bad({ geometry: square(13.0, 80.22) })).status).toBe(400); // swapped
    expect((await bad({ geometry: { type: 'Polygon', coordinates: [[[80, 13], [80.001, 13.001], [80.001, 13], [80, 13.001], [80, 13]]] } })).status).toBe(400); // bow-tie
    expect((await bad({ extent: 5, extentUnit: 'sqm', lat: 28.6, lng: 77.2 })).status).toBe(400); // Delhi
  });

  it('values a plot with the most specific rate in force', async () => {
    const p = await create({ surveyNo: '50', subdivisionNo: '2', extent: 1000, extentUnit: 'sqft' });
    const other = await create({ surveyNo: '51', extent: 1000, extentUnit: 'sqft', street: 'Second Street' });
    const rate = { district: 'chennai', village: 'testpuram', unit: 'sqft', sourceRef: 'test' };
    const add = await send(owner, 'POST', '/rates', { rates: [
      { ...rate, rate: 1000, effectiveFrom: '2024-01-01' },
      { ...rate, rate: 1200, effectiveFrom: '2025-01-01' },
      { ...rate, rate: 9999, effectiveFrom: '2099-01-01' },
      { ...rate, rate: 3000, street: 'First Street', effectiveFrom: '2024-01-01' },
      { ...rate, rate: 8000, landUse: 'commercial', effectiveFrom: '2025-01-01' },
    ] });
    expect(add.status).toBe(201);
    const read = async (id: string) => json<Plot>(await send(engineer, 'GET', `/parcels/${id}`));
    expect((await read(other.id)).guideline_value).toBe('1200000.00');
    expect((await read(other.id)).guideline_match).toBe('village');
    expect((await read(p.id)).guideline_value).toBe('3000000.00');
    await send(owner, 'POST', '/rates', { rates: [{ ...rate, rate: 5000, surveyNo: '50', effectiveFrom: '2023-01-01' }] });
    expect((await read(p.id)).guideline_value).toBe('5000000.00');
    expect((await read(p.id)).guideline_match).toBe('survey');
    expect((await send(engineer, 'POST', '/rates', { rates: [{ ...rate, rate: 1, effectiveFrom: '2025-01-01' }] })).status).toBe(403);
  });

  it('verification needs a reference and is dropped when the details change', async () => {
    const p = await create({ surveyNo: '60', extent: 10, extentUnit: 'cent' });
    expect((await send(owner, 'POST', `/parcels/${p.id}/verify`, { status: 'verified' })).status).toBe(400);
    const v = await json<Plot>(await send(owner, 'POST', `/parcels/${p.id}/verify`, { status: 'verified', reference: 'Patta copy 22 Dec' }));
    expect(v.record_status).toBe('verified');
    const noted = await json<Plot>(await send(owner, 'PATCH', `/parcels/${p.id}`, { notes: 'corner plot', version: v.version }));
    expect(noted.record_status).toBe('verified');
    expect((await send(owner, 'PATCH', `/parcels/${p.id}`, { notes: 'stale', version: v.version })).status).toBe(409);
    const changed = await json<Plot>(await send(owner, 'PATCH', `/parcels/${p.id}`, { ownerName: 'New Owner' }));
    expect(changed.record_status).toBe('unverified');
    expect(changed.owner_name).toBe('New Owner');
  });

  it('imports good rows and reports the rest', async () => {
    const res = await send(owner, 'POST', '/parcels/import', { parcels: [
      { ...base, surveyNo: '200', geometry: square(80.23, 13.01) },
      { ...base, surveyNo: '200', extent: 5, extentUnit: 'cent' },
      { ...base, extent: 5, extentUnit: 'cent' },
      { ...base, surveyNo: '201', extent: 5, extentUnit: 'cent', lat: 13.02, lng: 80.24 },
    ] });
    if (res.status !== 201) throw new Error(await res.text());
    const r = await json<{ created: number; errors: { row: number; message: string }[] }>(res);
    expect(r.created).toBe(2);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3]);
    const box = await json<{ parcels: Plot[] }>(await send(owner, 'GET', '/parcels?bbox=80.235,13.015,80.245,13.025'));
    expect(box.parcels.map((p) => p.survey_no)).toEqual(['201']);
    expect((await send(owner, 'GET', '/parcels?bbox=1,2,x')).status).toBe(400);
  });

  it('checks what may be built, using the smaller of recorded and drawn extent', async () => {
    const p = await create({ surveyNo: '300', extent: 5000, extentUnit: 'sqm', geometry: square(80.25, 13.03) });
    const res = await send(engineer, 'GET', `/parcels/${p.id}/feasibility?roadWidthM=12&buildingHeightM=12&dwellings=6`);
    expect(res.status).toBe(200);
    const f = await json<{ plotAreaSqm: number; allowed: boolean; maxFloorAreaSqm: number; setbacks: { frontM: number } }>(res);
    expect(f.plotAreaSqm).toBeCloseTo(p.drawn_area_sqm!, 1);
    expect(f.allowed).toBe(true);
    expect(f.setbacks.frontM).toBe(3);
    expect((await send(engineer, 'GET', `/parcels/${p.id}/feasibility?roadWidthM=abc&buildingHeightM=12&dwellings=6`)).status).toBe(400);
  });

  it('puts a project on the map', async () => {
    const set = await send(owner, 'POST', '/sites', { projectId: PROJECT, lat: 13.05, lng: 80.25 });
    expect(set.status).toBe(201);
    const sites = await json<{ project_id: string; lat: number }[]>(await send(engineer, 'GET', '/sites'));
    expect(sites.find((s) => s.project_id === PROJECT)?.lat).toBeCloseTo(13.05, 6);
    expect((await send(owner, 'POST', '/sites', { projectId: GLOBEX_PROJECT, lat: 13, lng: 80 })).status).toBe(400);
  });

  it('deletes a plot', async () => {
    const p = await create({ surveyNo: '400', extent: 1, extentUnit: 'acre' });
    expect((await send(owner, 'DELETE', `/parcels/${p.id}`)).status).toBe(200);
    expect((await send(owner, 'GET', `/parcels/${p.id}`)).status).toBe(404);
  });
});
