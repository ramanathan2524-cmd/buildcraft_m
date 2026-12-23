/**
 * HTTP e2e for building plans: cost and rule results, firm rates, the link to an
 * approved drawing, conversion to an estimate, permissions and tenant isolation.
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
const input = {
  city: 'chennai', areaType: 'other', plotAreaSqm: 222.967296, roadWidthM: 9, heightM: 7, homes: 1,
  floors: [{ name: 'Ground', use: 'homes', areaSqm: 92.90304 }], cars: 2, twoWheelers: 0, hasSewer: true, quality: 'standard', lifts: 0, compoundWall: false,
};

d('HTTP e2e — building plans', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });
  const call = async (user: string, path: string, method = 'GET', body?: object, extra: object = {}) => {
    const res = await h.call(`/building${path}`, { tok: await h.token(user), org: ACME, method, body, ...extra });
    return { status: res.status, data: ((await res.json().catch(() => ({}))) as { data?: any }).data };
  };

  it('works out cost and rules, and rejects designs that make no sense', async () => {
    const r = await call(ENGINEER, '/calculate', 'POST', input);
    expect(r.status).toBeLessThan(300);
    expect(r.data.cost.buildingTotal).toBeCloseTo(2450000, 0);
    expect(r.data.rules.verdict).toBe('confirm');
    expect((await call(ENGINEER, '/calculate', 'POST', { ...input, homes: 0 })).status).toBe(400);
    expect((await call(ENGINEER, '/calculate', 'POST', { ...input, floors: [] })).status).toBe(400);
    expect((await call(ENGINEER, '/calculate', 'POST', { ...input, city: 'mumbai' })).status).toBe(400);
    expect((await call(CLIENT, '/calculate', 'POST', input)).status).toBe(403);
  });

  it('keeps firm rates per city, for approvers only', async () => {
    expect((await call(ENGINEER, '/rates', 'PUT', { city: 'chennai', rates: { standard: 3000 } })).status).toBe(403);
    expect((await call(OWNER, '/rates', 'PUT', { city: 'chennai', rates: { standard: -1 } })).status).toBe(400);
    expect((await call(OWNER, '/rates', 'PUT', { city: 'chennai', rates: { nonsense: 1 } })).status).toBe(400);
    expect((await call(OWNER, '/rates', 'PUT', { city: 'chennai', rates: { standard: 3000 } })).status).toBe(200);
    expect((await call(ENGINEER, '/calculate', 'POST', input)).data.cost.buildingTotal).toBeCloseTo(3000000, 0);
    const other = await h.call('/building/rates?city=chennai', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(((await other.json()) as any).data.find((r: any) => r.key === 'standard')).toMatchObject({ value: 2450, custom: false });
    await call(OWNER, '/rates', 'PUT', { city: 'chennai', rates: {} });
    expect((await call(OWNER, '/rates?city=chennai')).data.find((r: any) => r.key === 'standard').value).toBe(2450);
  });

  it('follows the drawing from waiting, to approved, to changed', async () => {
    const drawings = async (user: string, path: string, body: object = {}) =>
      ((await (await h.call(`/drawings${path}`, { tok: await h.token(user), org: ACME, method: 'POST', body })).json()) as any).data;
    const drawing = await drawings(ENGINEER, '', { projectId: PROJECT, number: 'PLAN-1', title: 'House', discipline: 'architectural' });
    const a = await drawings(ENGINEER, `/${drawing.id}/revisions`, { revision: 'A' });
    let plan = (await call(ENGINEER, '/plans', 'POST', { projectId: PROJECT, name: 'House', drawingId: drawing.id, input })).data;
    expect(plan.design).toBe('waiting');
    await drawings(OWNER, `/${drawing.id}/revisions/${a.id}/approve`);
    const save = (version: number) => call(ENGINEER, `/plans/${plan.id}`, 'PUT', { name: 'House', drawingId: drawing.id, input }, { headers: { 'if-match': String(version) } });
    plan = (await save(1)).data;
    expect(plan).toMatchObject({ design: 'current', drawing_revision: 'A', version: 2 });
    expect((await save(1)).status).toBe(409);
    const b = await drawings(ENGINEER, `/${drawing.id}/revisions`, { revision: 'B' });
    await drawings(OWNER, `/${drawing.id}/revisions/${b.id}/approve`);
    const listed = (await call(ENGINEER, `/plans?projectId=${PROJECT}`)).data.find((p: any) => p.id === plan.id);
    expect(listed).toMatchObject({ design: 'changed', drawing_revision: 'A' });
    expect(listed.total).toBeGreaterThan(2450000);
  });

  it('becomes a draft estimate with the same total', async () => {
    const plan = (await call(ENGINEER, '/plans', 'POST', { projectId: PROJECT, name: 'Budget', input })).data;
    const total = (await call(ENGINEER, '/calculate', 'POST', input)).data.cost.total;
    const made = await call(ENGINEER, `/plans/${plan.id}/estimate`, 'POST');
    expect(made.data.estimate.status).toBe('draft');
    expect(Number(made.data.total)).toBeCloseTo(total, 1);
    expect((await call(ENGINEER, `/plans?projectId=${PROJECT}`)).data.find((p: any) => p.id === plan.id).estimate_number).toBe(made.data.estimate.number);
    expect((await call(ENGINEER, `/plans/${plan.id}`, 'DELETE')).status).toBe(200);
  });

  it('is limited to project members and to the firm', async () => {
    const plan = (await call(ENGINEER, '/plans', 'POST', { projectId: PROJECT, name: 'Private', input })).data;
    const tok = await h.token(GLOBEX_OWNER);
    const list = await h.call(`/building/plans?projectId=${PROJECT}`, { tok, org: GLOBEX });
    expect(((await list.json()) as any).data).toEqual([]);
    expect((await h.call(`/building/plans/${plan.id}`, { tok, org: GLOBEX, method: 'DELETE' })).status).toBe(404);
    expect((await h.call('/building/plans', { tok, org: GLOBEX, method: 'POST', body: { projectId: PROJECT, name: 'Nope', input } })).status).toBe(403);
    expect((await call(OWNER, '/plans', 'POST', { projectId: PROJECT, name: 'Owner', input })).status).toBe(403);
  });
});
