/** HTTP e2e: project summary, Vastu, quotation checks, vendor scores, investors, properties. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const d = process.env.DATABASE_URL ? describe : describe.skip;
const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

d('HTTP e2e — studio tools', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });
  const call = async (user: string, path: string, method = 'GET', body?: object, version?: number, org = ACME) => {
    const res = await h.call(path, { tok: await h.token(user), org, method, body, headers: version === undefined ? undefined : { 'if-match': String(version) } });
    return { status: res.status, data: ((await res.json().catch(() => ({}))) as { data?: any }).data };
  };

  it('shows a project at a glance, without money for people who may not see it', async () => {
    const before = await call(ENGINEER, `/projects/${PROJECT}/summary`);
    expect(before.status).toBe(200);
    expect(before.data.money).toMatchObject({ value: expect.any(Number), received: expect.any(Number) });
    expect((await call(ENGINEER, `/projects/${PROJECT}/progress`, 'POST', { percent: 101, phase: 'construction', status: 'on_track' })).status).toBe(400);
    const after = await call(ENGINEER, `/projects/${PROJECT}/progress`, 'POST', { percent: 64, phase: 'construction', status: 'on_track', note: 'Slab done' });
    expect(after.data.progress).toMatchObject({ percent: 64, phase: 'construction', status: 'on_track' });
    expect(after.data.activity[0]).toMatchObject({ kind: 'progress', detail: '64' });
    const client = await call(CLIENT, `/projects/${PROJECT}/summary`);
    expect(client.data.money).toBeNull();
    expect(client.data.progress.percent).toBe(64);
    expect((await call(OWNER, `/projects/${PROJECT}/progress`, 'POST', { percent: 5, phase: 'design', status: 'on_track' })).status).toBe(403);
    expect((await call(GLOBEX_OWNER, `/projects/${PROJECT}/summary`, 'GET', undefined, undefined, GLOBEX)).status).toBe(404);
  });

  it('saves a Vastu review, judges it and refuses stale changes', async () => {
    const base = { frame: { x: 0, y: 0, w: 1, h: 1 }, rooms: [{ kind: 'kitchen', x: 0.9, y: 0.9 }], topDirection: 'N' };
    expect((await call(ENGINEER, '/vastu/check', 'POST', base)).data[0]).toMatchObject({ zone: 'SE', verdict: 'good' });
    expect((await call(ENGINEER, '/vastu/check', 'POST', { ...base, rooms: [{ kind: 'pool', x: 0, y: 0 }] })).status).toBe(400);
    const review = { ...base, name: 'Ground floor', questions: [{ text: 'Move the toilet?', decision: 'open' }] };
    const made = await call(ENGINEER, '/vastu/reviews', 'POST', { ...review, projectId: PROJECT });
    expect(made.data.reviews[0].findings[0].verdict).toBe('good');
    const id = made.data.id;
    const turned = await call(ENGINEER, `/vastu/reviews/${id}`, 'PUT', { ...review, topDirection: 'S' }, 1);
    expect(turned.data.reviews[0].findings[0]).toMatchObject({ zone: 'NW', verdict: 'ok' });
    expect((await call(ENGINEER, `/vastu/reviews/${id}`, 'PUT', review, 1)).status).toBe(409);
    expect((await call(ENGINEER, `/vastu/reviews/${id}`, 'PUT', review)).status).toBe(400);
    expect((await call(WORKER, `/vastu/reviews/${id}`, 'DELETE')).status).toBe(403);
    expect((await call(ENGINEER, '/vastu/reviews', 'POST', { ...review, projectId: PROJECT, drawingId: PROJECT })).status).toBe(404);
    expect((await call(ENGINEER, `/vastu/reviews/${id}`, 'DELETE')).data).toEqual([]);
  });

  let vendorId = '';
  it('checks a quotation against what was paid before', async () => {
    vendorId = (await call(OWNER, '/vendors', 'POST', { name: 'Score Cement Co' })).data.id;
    await h.call(`/projects/${PROJECT}/members`, { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { userId: OWNER, projectRole: 'OrganizationOwner' } });
    const po = (await call(OWNER, '/purchase-orders', 'POST', { projectId: PROJECT, vendorId, items: [{ description: 'Zed Cement, 53 grade', quantity: 10, unit: 'bags', unitPrice: 400 }] })).data;
    const quote = { title: 'Cement', vendorName: 'Other Traders', lines: [{ description: 'zed cement 53 grade', unit: 'bag', quantity: 100, rate: 500, amount: 51000 }], taxPct: 18, statedTotal: 60180, decision: 'open' };
    const early = await call(ENGINEER, '/quote-checks', 'POST', { ...quote, projectId: PROJECT });
    expect(early.data.checks[0].result.compared).toBe(0);
    expect((await call(OWNER, `/purchase-orders/${po.id}/issue`, 'POST', undefined, po.version)).status).toBeLessThan(300);
    const now = (await call(ENGINEER, `/quote-checks?projectId=${PROJECT}`)).data[0];
    expect(now.result.findings.map((f: any) => f.kind)).toEqual(['sum', 'high']);
    expect(now.result.saving).toBe(10000);
    const done = await call(ENGINEER, `/quote-checks/${now.id}`, 'PUT', { ...quote, decision: 'rejected' }, 1);
    expect(done.data.checks[0].decision).toBe('rejected');
    expect((await call(ENGINEER, `/quote-checks/${now.id}`, 'PUT', quote, 1)).status).toBe(409);
    expect((await call(CLIENT, `/quote-checks?projectId=${PROJECT}`)).status).toBe(403);
  });

  it('scores vendors from orders and ratings, and lets people remove only their own rating', async () => {
    const mine = (list: any[]) => list.find((v) => v.id === vendorId);
    expect(mine((await call(ENGINEER, '/vendor-scores')).data)).toMatchObject({ orders: 1, ordered_value: 4000, received_pct: 0, ratings: 0, rating: null });
    const rated = await call(ENGINEER, `/vendor-scores/${vendorId}/ratings`, 'POST', { quality: 5, timing: 3, price: 4, service: 4 });
    expect(mine(rated.data)).toMatchObject({ ratings: 1, rating: 4 });
    const [r] = (await call(OWNER, `/vendor-scores/${vendorId}/ratings`)).data;
    expect(r.mine).toBe(false);
    expect((await call(OWNER, `/vendor-scores/ratings/${r.id}`, 'DELETE')).status).toBe(404);
    expect(mine((await call(ENGINEER, `/vendor-scores/ratings/${r.id}`, 'DELETE')).data).ratings).toBe(0);
    expect((await call(GLOBEX_OWNER, `/vendor-scores/${vendorId}/ratings`, 'POST', { quality: 1, timing: 1, price: 1, service: 1 }, undefined, GLOBEX)).status).toBe(404);
  });

  it('keeps investors private, adds up payments and never shares out more than 100%', async () => {
    expect((await call(ENGINEER, '/investors')).status).toBe(403);
    let list = (await call(OWNER, '/investors', 'POST', { name: 'Meena', email: '' })).data;
    list = (await call(OWNER, '/investors', 'POST', { name: 'Arun' })).data;
    const [arun, meena] = list;
    list = (await call(OWNER, `/investors/${meena.id}/investments`, 'POST', { projectId: PROJECT, committed: 5000000, sharePct: 60 })).data;
    const inv = list.find((x: any) => x.id === meena.id).investments[0];
    expect((await call(OWNER, `/investors/${meena.id}/investments`, 'POST', { projectId: PROJECT, committed: 1 })).status).toBe(409);
    expect((await call(OWNER, `/investors/${arun.id}/investments`, 'POST', { projectId: PROJECT, committed: 1000, sharePct: 41 })).status).toBe(400);
    expect((await call(OWNER, `/investors/investments/${inv.id}`, 'PUT', { committed: 6000000, sharePct: 100 }, inv.version)).status).toBe(200);
    expect((await call(OWNER, `/investors/investments/${inv.id}/entries`, 'POST', { kind: 'paid_in', amount: 100, onDate: '2026-02-30' })).status).toBe(400);
    await call(OWNER, `/investors/investments/${inv.id}/entries`, 'POST', { kind: 'paid_in', amount: 2000000, onDate: '2026-01-05' });
    list = (await call(OWNER, `/investors/investments/${inv.id}/entries`, 'POST', { kind: 'paid_out', amount: 50000.5, onDate: '2026-06-05' })).data;
    const got = list.find((x: any) => x.id === meena.id).investments[0];
    expect(got).toMatchObject({ committed: 6000000, paid_in: 2000000, paid_out: 50000.5 });
    expect((await call(OWNER, `/investors/${meena.id}`, 'DELETE')).status).toBe(400);
    for (const e of got.entries) await call(OWNER, `/investors/entries/${e.id}`, 'DELETE');
    expect((await call(OWNER, `/investors/${meena.id}`, 'DELETE')).data).toHaveLength(1);
    expect((await call(GLOBEX_OWNER, '/investors', 'GET', undefined, undefined, GLOBEX)).data).toEqual([]);
  });

  it('tracks properties with the guideline value for the area', async () => {
    await call(OWNER, '/land/rates', 'POST', { rates: [{ district: 'Chennai', village: 'Zedpuram', rate: 1000, unit: 'sqm', effectiveFrom: '2025-01-01', sourceRef: 'test' }] });
    const lead = { title: 'Corner plot', kind: 'plot', stage: 'new', district: 'chennai', village: 'zedpuram', askingPrice: 300000, extentSqm: 200 };
    expect((await call(OWNER, '/properties', 'POST', { ...lead, link: 'javascript:alert(1)' })).status).toBe(400);
    expect((await call(OWNER, '/properties', 'POST', { ...lead, lat: 13 })).status).toBe(400);
    const made = await call(OWNER, '/properties', 'POST', { ...lead, link: 'https://example.com/a', lat: 13, lng: 80 });
    const p = made.data.properties[0];
    expect(p).toMatchObject({ guideline_per_sqm: 1000, others_per_sqm: null, asking_price: 300000 });
    expect(p.papers.length).toBeGreaterThan(4);
    const moved = await call(OWNER, `/properties/${p.id}`, 'PUT', { ...lead, stage: 'papers', nextOn: '2026-12-30' }, p.version);
    expect(moved.data.properties[0]).toMatchObject({ stage: 'papers', next_on: '2026-12-30', papers: p.papers });
    expect((await call(ENGINEER, '/properties')).status).toBe(403);
    expect((await call(OWNER, `/properties/${p.id}`, 'DELETE')).data).toEqual([]);
  });
});
