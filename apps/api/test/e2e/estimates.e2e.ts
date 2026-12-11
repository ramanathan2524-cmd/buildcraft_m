/**
 * HTTP e2e for estimates / BOQ (phase 5, slice 7): a priced bill of quantities
 * (quantity × rate = amount; total = Σ amounts), draft-only item editing, the
 * maker-checker approval lifecycle, immutability of approved estimates,
 * permission scoping, optimistic concurrency, and cross-tenant isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Estimate { id: string; number: string; title: string; status: string; created_by: string | null; approved_by: string | null; version: number }
interface Item { id: string; description: string; quantity: string; rate: string; amount: string }
interface Detail { estimate: Estimate; items: Item[]; total: string }

d('HTTP e2e — estimates / BOQ', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  async function createEstimate(tok: string, items?: object[], title = 'Civil BOQ') {
    return h.call('/estimates', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title, items } });
  }
  async function estAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/estimates/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function detail(tok: string, id: string): Promise<Detail> {
    return ((await (await h.call(`/estimates/${id}`, { tok, org: ACME })).json()) as { data: Detail }).data;
  }

  it('member prepares a BOQ with priced items; total = Σ qty×rate; client without estimate:read blocked', async () => {
    const res = await createEstimate(await h.token(ENGINEER), [
      { description: 'Excavation', unit: 'cum', quantity: 10, rate: 500 },
      { description: 'PCC', unit: 'cum', quantity: 4, rate: 1000 },
    ]);
    expect([200, 201]).toContain(res.status);
    const data = ((await res.json()) as { data: Detail }).data;
    expect(data.estimate.status).toBe('draft');
    expect(data.estimate.number).toMatch(/^EST-\d{4}$/);
    expect(Number(data.total)).toBe(9000); // 10×500 + 4×1000

    const client = await h.call(`/estimates?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('draft items can be added, updated and removed; the total tracks them', async () => {
    const eng = await h.token(ENGINEER);
    const est = ((await (await createEstimate(eng, [{ description: 'Excavation', quantity: 10, rate: 500 }])).json()) as { data: Detail }).data;
    expect(Number(est.total)).toBe(5000);

    const added = ((await (await h.call(`/estimates/${est.estimate.id}/items`, { tok: eng, org: ACME, method: 'POST', body: { description: 'Rebar', quantity: 2, rate: 250 } })).json()) as { data: Item }).data;
    expect(Number((await detail(eng, est.estimate.id)).total)).toBe(5500);

    await h.call(`/estimates/items/${added.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { quantity: 4, rate: 250 } });
    expect(Number((await detail(eng, est.estimate.id)).total)).toBe(6000); // 5000 + 4×250

    await h.call(`/estimates/items/${added.id}`, { tok: eng, org: ACME, method: 'DELETE' });
    expect(Number((await detail(eng, est.estimate.id)).total)).toBe(5000);
  });

  it('lifecycle: engineer submits → owner approves; engineer cannot approve; cannot approve a draft', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let est = ((await (await createEstimate(eng, [{ description: 'Work', quantity: 1, rate: 1000 }])).json()) as { data: Detail }).data.estimate;

    expect((await estAction(owner, est.id, 'approve', est.version)).status).toBe(400); // draft

    const sub = await estAction(eng, est.id, 'submit', est.version);
    expect(sub.status).toBe(201);
    est = ((await sub.json()) as { data: Estimate }).data;
    expect(est.status).toBe('submitted');

    expect((await estAction(eng, est.id, 'approve', est.version)).status).toBe(403); // no estimate:approve

    const appr = await estAction(owner, est.id, 'approve', est.version);
    expect(appr.status).toBe(201);
    const approved = ((await appr.json()) as { data: Estimate }).data;
    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(OWNER);
  });

  it('approved estimates are immutable (edit title → 409; add item → 409)', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let est = ((await (await createEstimate(eng, [{ description: 'Work', quantity: 1, rate: 1000 }])).json()) as { data: Detail }).data.estimate;
    est = ((await (await estAction(eng, est.id, 'submit', est.version)).json()) as { data: Estimate }).data;
    est = ((await (await estAction(owner, est.id, 'approve', est.version)).json()) as { data: Estimate }).data;

    const edit = await h.call(`/estimates/${est.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { title: 'Renamed' }, headers: { 'if-match': String(est.version) } });
    expect(edit.status).toBe(409);
    const addItem = await h.call(`/estimates/${est.id}/items`, { tok: eng, org: ACME, method: 'POST', body: { description: 'Late', quantity: 1, rate: 1 } });
    expect(addItem.status).toBe(409);
  });

  it('reject path records a reason', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let est = ((await (await createEstimate(eng, [{ description: 'Work', quantity: 1, rate: 1 }])).json()) as { data: Detail }).data.estimate;
    est = ((await (await estAction(eng, est.id, 'submit', est.version)).json()) as { data: Estimate }).data;
    const rej = await estAction(owner, est.id, 'reject', est.version, { rejectReason: 'Rates too high' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Estimate }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const eng = await h.token(ENGINEER);
    const est = ((await (await createEstimate(eng, [{ description: 'Work', quantity: 1, rate: 1 }])).json()) as { data: Detail }).data.estimate;
    expect((await estAction(eng, est.id, 'submit', est.version)).status).toBe(201);
    expect((await estAction(eng, est.id, 'submit', est.version)).status).toBe(409);
  });

  it('budget analytics rolls up the approved baseline and the pipeline', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    // Approve an estimate worth 30000 (6×5000); leave a draft worth 2000 in the pipeline.
    let est = ((await (await createEstimate(eng, [{ description: 'Approved work', quantity: 6, rate: 5000 }], 'Budget approved')).json()) as { data: Detail }).data.estimate;
    est = ((await (await estAction(eng, est.id, 'submit', est.version)).json()) as { data: Estimate }).data;
    expect((await estAction(owner, est.id, 'approve', est.version)).status).toBe(201);
    await createEstimate(eng, [{ description: 'Draft work', quantity: 2, rate: 1000 }], 'Budget draft');

    interface Analytics {
      total: number;
      byStatus: { draft: number; submitted: number; approved: number; rejected: number };
      approvedValue: number; submittedValue: number; draftValue: number;
    }
    const res = await h.call(`/estimates/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byStatus.approved).toBeGreaterThanOrEqual(1);
    expect(a.approvedValue).toBeGreaterThanOrEqual(30000);
    expect(a.draftValue).toBeGreaterThanOrEqual(2000);

    // estimate:read gates it — a client is refused.
    expect((await h.call(`/estimates/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s estimates [§15.17]', async () => {
    const res = await h.call(`/estimates?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Estimate[] }).data).toHaveLength(0);
  });
});
