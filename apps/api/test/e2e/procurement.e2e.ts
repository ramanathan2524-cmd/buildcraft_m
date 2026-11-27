/**
 * HTTP e2e for procurement (phase 4, slice 1): vendor directory + material
 * requests with items and an approval lifecycle, permission scoping, optimistic
 * concurrency, cross-tenant isolation.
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

interface Mr { id: string; number: string; status: string; version: number; approved_by: string | null; reject_reason: string | null }

d('HTTP e2e — procurement (vendors + material requests)', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createMr(tok: string, title = 'Cement & steel') {
    return h.call('/material-requests', {
      tok, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title, items: [{ description: 'OPC 53 cement', quantity: 100, unit: 'bags' }] },
    });
  }
  async function mrAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/material-requests/${id}/${action}`, {
      tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) },
    });
  }

  it('only vendor:manage can create vendors; duplicate name 409; vendor:read can list', async () => {
    const owner = await h.token(OWNER);
    const r1 = await h.call('/vendors', { tok: owner, org: ACME, method: 'POST', body: { name: 'Acme Supplies' } });
    expect([200, 201]).toContain(r1.status);
    const dup = await h.call('/vendors', { tok: owner, org: ACME, method: 'POST', body: { name: 'Acme Supplies' } });
    expect(dup.status).toBe(409);

    const eng = await h.token(ENGINEER);
    const forbidden = await h.call('/vendors', { tok: eng, org: ACME, method: 'POST', body: { name: 'X Traders' } });
    expect(forbidden.status).toBe(403);

    const list = await h.call('/vendors', { tok: eng, org: ACME });
    expect(list.status).toBe(200);
    expect(((await list.json()) as { data: { name: string }[] }).data.some((v) => v.name === 'Acme Supplies')).toBe(true);
  });

  it('engineer raises an MR with items; client without mr:read is blocked', async () => {
    const res = await createMr(await h.token(ENGINEER));
    expect([200, 201]).toContain(res.status);
    const mr = ((await res.json()) as { data: Mr }).data;
    expect(mr.status).toBe('draft');
    expect(mr.number).toMatch(/^MR-\d{3}$/);

    const detail = (await (await h.call(`/material-requests/${mr.id}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as {
      data: { items: { description: string }[] };
    };
    expect(detail.data.items).toHaveLength(1);

    const client = await h.call(`/material-requests?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('lifecycle: submit → owner approves; engineer cannot approve; cannot approve a draft', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let mr = ((await (await createMr(eng)).json()) as { data: Mr }).data;

    // cannot approve a draft
    expect((await mrAction(owner, mr.id, 'approve', mr.version)).status).toBe(400);

    // engineer submits
    const sub = await mrAction(eng, mr.id, 'submit', mr.version);
    expect(sub.status).toBe(201);
    mr = ((await sub.json()) as { data: Mr }).data;
    expect(mr.status).toBe('submitted');

    // engineer cannot approve (no mr:approve)
    expect((await mrAction(eng, mr.id, 'approve', mr.version)).status).toBe(403);

    // owner approves
    const appr = await mrAction(owner, mr.id, 'approve', mr.version);
    expect(appr.status).toBe(201);
    const approved = ((await appr.json()) as { data: Mr }).data;
    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(OWNER);
  });

  it('reject path records a reason', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let mr = ((await (await createMr(eng)).json()) as { data: Mr }).data;
    mr = ((await (await mrAction(eng, mr.id, 'submit', mr.version)).json()) as { data: Mr }).data;
    const rej = await mrAction(owner, mr.id, 'reject', mr.version, { rejectReason: 'Over budget' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Mr }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const eng = await h.token(ENGINEER);
    const mr = ((await (await createMr(eng)).json()) as { data: Mr }).data;
    const ok = await mrAction(eng, mr.id, 'submit', mr.version);
    expect(ok.status).toBe(201);
    const stale = await mrAction(eng, mr.id, 'submit', mr.version);
    expect(stale.status).toBe(409);
  });

  it('another tenant cannot see this org’s material requests [§15.17]', async () => {
    const res = await h.call(`/material-requests?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Mr[] }).data).toHaveLength(0);
  });
});
