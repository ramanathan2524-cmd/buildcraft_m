/** HTTP e2e for government permits: list from a design, tracking, alerts, permissions and isolation. */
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
  city: 'chennai', areaType: 'other', plotAreaSqm: 900, roadWidthM: 12, heightM: 14, homes: 10, lifts: 1,
  floors: [1, 2, 3, 4].map((k) => ({ name: `F${k}`, use: 'homes', areaSqm: 300 })), cars: 12, twoWheelers: 10, hasSewer: true, quality: 'standard', compoundWall: true,
};
const iso = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

d('HTTP e2e — permits', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });
  const call = async (user: string, path: string, method = 'GET', body?: object, headers?: Record<string, string>, org = ACME) => {
    const res = await h.call(path, { tok: await h.token(user), org, method, body, headers });
    return { status: res.status, data: ((await res.json().catch(() => ({}))) as { data?: any }).data };
  };
  const body = (p: any, patch: object = {}) => ({ status: p.status, documents: p.documents, ...patch });
  const put = (p: any, patch: object, version = p.version) => call(ENGINEER, `/permits/${p.id}`, 'PUT', body(p, patch), { 'if-match': String(version) });

  it('builds the list from a design once, and only for this project', async () => {
    const plan = (await call(ENGINEER, '/building/plans', 'POST', { projectId: PROJECT, name: 'Flats', input })).data;
    const first = await call(ENGINEER, '/permits/start', 'POST', { projectId: PROJECT, planId: plan.id });
    expect(first.status).toBeLessThan(300);
    const keys = first.data.map((p: any) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['planning', 'rera', 'plinth', 'lift', 'completion', 'power']));
    expect(first.data[0].stage).toBe('before');
    expect(first.data.at(-1).stage).toBe('finish');
    const again = await call(ENGINEER, '/permits/start', 'POST', { projectId: PROJECT, planId: plan.id });
    expect(again.data).toHaveLength(first.data.length);
    expect((await call(ENGINEER, '/permits/start', 'POST', { projectId: PROJECT, planId: PROJECT })).status).toBe(404);
    expect((await call(CLIENT, '/permits/start', 'POST', { projectId: PROJECT })).status).toBe(403);
  });

  it('tracks papers and dates, fills the end date, and refuses stale or impossible changes', async () => {
    const find = async (key: string) => (await call(ENGINEER, `/permits?projectId=${PROJECT}`)).data.find((p: any) => p.key === key);
    let p = await find('planning');
    expect((await put(p, { status: 'granted' })).status).toBe(400);
    expect((await put(p, { status: 'granted', appliedOn: '2026-03-01', grantedOn: '2026-02-01' })).status).toBe(400);
    expect((await put(p, { dueOn: '2026-02-30' })).status).toBe(400);
    const documents = p.documents.map((x: any, k: number) => ({ ...x, done: k === 0 }));
    expect((await put(p, { documents, status: 'applied', appliedOn: '2026-01-05', referenceNo: 'CMDA/1', fee: 4200.5 })).status).toBe(200);
    expect((await put(p, { status: 'todo' })).status).toBe(409);
    p = await find('planning');
    expect(p).toMatchObject({ status: 'applied', reference_no: 'CMDA/1', fee: 4200.5, applied_on: '2026-01-05' });
    expect(p.documents[0].done).toBe(true);
    await put(p, { status: 'granted', appliedOn: p.applied_on, grantedOn: '2026-02-01' });
    p = await find('planning');
    expect(p.expires_on).toBe('2031-01-31');
    await put(p, { grantedOn: p.granted_on, expiresOn: iso(30) });
    expect(await find('planning')).toMatchObject({ alert: 'expiring', days: 30 });
  });

  it('adds and removes the team\'s own items', async () => {
    const made = (await call(ENGINEER, '/permits', 'POST', { projectId: PROJECT, title: 'Tree cutting permission', authority: 'Forest department', stage: 'before' })).data;
    const mine = made.find((p: any) => p.title === 'Tree cutting permission');
    expect(mine.key).toBeNull();
    await put(mine, { dueOn: iso(-3) });
    const run = await call(OWNER, '/portfolio/alerts/run', 'POST', {});
    expect(run.status).toBeLessThan(300);
    expect(run.data.subjects.permitsNeedingAction).toBeGreaterThanOrEqual(2);
    const notes = (await call(ENGINEER, '/notifications')).data;
    expect(notes.filter((x: any) => x.type.startsWith('permit.')).map((x: any) => x.type)).toEqual(expect.arrayContaining(['permit.expiring', 'permit.overdue']));
    const left = (await call(ENGINEER, `/permits/${mine.id}`, 'DELETE')).data;
    expect(left.some((p: any) => p.id === mine.id)).toBe(false);
  });

  it('hides permits from other firms', async () => {
    expect((await call(GLOBEX_OWNER, `/permits?projectId=${PROJECT}`, 'GET', undefined, undefined, GLOBEX)).data).toEqual([]);
    const p = (await call(ENGINEER, `/permits?projectId=${PROJECT}`)).data[0];
    expect((await call(GLOBEX_OWNER, `/permits/${p.id}`, 'DELETE', undefined, undefined, GLOBEX)).status).toBe(404);
  });
});
