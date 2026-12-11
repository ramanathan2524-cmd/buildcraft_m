/**
 * HTTP e2e for contracts & change orders (phase 5, slice 3): contract lifecycle
 * (draft → active → closed/cancelled), change orders raised only against an
 * active contract, maker-checker approval, immutability of approved change
 * orders, revised-value maths (original + Σ approved change orders, incl.
 * deductions), permission scoping, optimistic concurrency, cross-tenant isolation.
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

interface Contract { id: string; number: string; title: string; status: string; original_value: string; created_by: string | null; activated_by: string | null; version: number }
interface ChangeOrder { id: string; number: string; description: string; amount: string; status: string; created_by: string | null; approved_by: string | null; version: number }
interface ContractDetail { contract: Contract; changeOrders: ChangeOrder[]; originalValue: string; approvedAdjustments: string; revisedValue: string }

d('HTTP e2e — contracts & change orders', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  async function createContract(tok: string, originalValue = 100000, title = 'Main works') {
    return h.call('/contracts', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title, counterparty: 'Client Co', originalValue } });
  }
  async function contractAction(tok: string, id: string, action: string, version: number) {
    return h.call(`/contracts/${id}/${action}`, { tok, org: ACME, method: 'POST', headers: { 'if-match': String(version) } });
  }
  async function createCO(tok: string, contractId: string, amount: number, description = 'Extra scope') {
    return h.call(`/contracts/${contractId}/change-orders`, { tok, org: ACME, method: 'POST', body: { description, amount } });
  }
  async function coAction(tok: string, coId: string, action: string, version: number, body?: object) {
    return h.call(`/contracts/change-orders/${coId}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function detail(tok: string, id: string): Promise<ContractDetail> {
    return ((await (await h.call(`/contracts/${id}`, { tok, org: ACME })).json()) as { data: ContractDetail }).data;
  }
  /** engineer creates, owner activates — returns the active contract. */
  async function activeContract(originalValue = 100000): Promise<Contract> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await createContract(eng, originalValue)).json()) as { data: Contract }).data;
    return ((await (await contractAction(owner, c.id, 'activate', c.version)).json()) as { data: Contract }).data;
  }
  /** engineer raises & submits a CO, owner approves — returns the approved CO. */
  async function approvedCO(contractId: string, amount: number): Promise<ChangeOrder> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let co = ((await (await createCO(eng, contractId, amount)).json()) as { data: ChangeOrder }).data;
    co = ((await (await coAction(eng, co.id, 'submit', co.version)).json()) as { data: ChangeOrder }).data;
    return ((await (await coAction(owner, co.id, 'approve', co.version)).json()) as { data: ChangeOrder }).data;
  }

  it('project member with contract:create raises a contract; client without contract:read is blocked', async () => {
    const res = await createContract(await h.token(ENGINEER), 500000);
    expect([200, 201]).toContain(res.status);
    const c = ((await res.json()) as { data: Contract }).data;
    expect(c.status).toBe('draft');
    expect(c.number).toMatch(/^CON-\d{4}$/);

    const client = await h.call(`/contracts?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('lifecycle: owner activates a draft; engineer (no contract:approve) cannot activate', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await createContract(eng)).json()) as { data: Contract }).data;

    expect((await contractAction(eng, c.id, 'activate', c.version)).status).toBe(403);

    const act = await contractAction(owner, c.id, 'activate', c.version);
    expect(act.status).toBe(201);
    const active = ((await act.json()) as { data: Contract }).data;
    expect(active.status).toBe('active');
    expect(active.activated_by).toBe(OWNER);
  });

  it('change orders require an active contract', async () => {
    const eng = await h.token(ENGINEER);
    const c = ((await (await createContract(eng)).json()) as { data: Contract }).data; // draft
    expect((await createCO(eng, c.id, 1000)).status).toBe(400);
  });

  it('change-order lifecycle + revised value: engineer submits → owner approves; engineer cannot approve', async () => {
    const contract = await activeContract(100000);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    let co = ((await (await createCO(eng, contract.id, 25000)).json()) as { data: ChangeOrder }).data;
    expect(co.status).toBe('draft');
    expect(co.number).toMatch(/^CO-\d{4}$/);

    co = ((await (await coAction(eng, co.id, 'submit', co.version)).json()) as { data: ChangeOrder }).data;
    expect(co.status).toBe('submitted');

    expect((await coAction(eng, co.id, 'approve', co.version)).status).toBe(403); // no contract:approve

    const appr = await coAction(owner, co.id, 'approve', co.version);
    expect(appr.status).toBe(201);
    expect(((await appr.json()) as { data: ChangeOrder }).data.status).toBe('approved');

    const det = await detail(eng, contract.id);
    expect(Number(det.originalValue)).toBe(100000);
    expect(Number(det.approvedAdjustments)).toBe(25000);
    expect(Number(det.revisedValue)).toBe(125000);
  });

  it('a deduction (negative change order) lowers the revised value', async () => {
    const contract = await activeContract(100000);
    await approvedCO(contract.id, 30000);
    await approvedCO(contract.id, -10000);
    const det = await detail(await h.token(ENGINEER), contract.id);
    expect(Number(det.approvedAdjustments)).toBe(20000);
    expect(Number(det.revisedValue)).toBe(120000);
  });

  it('approved change orders are immutable (PATCH → 409)', async () => {
    const contract = await activeContract();
    const co = await approvedCO(contract.id, 5000);
    const edit = await h.call(`/contracts/change-orders/${co.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH', body: { amount: 1 }, headers: { 'if-match': String(co.version) },
    });
    expect(edit.status).toBe(409);
  });

  it('only draft contracts can be edited (editing an active one → 409)', async () => {
    const contract = await activeContract();
    const edit = await h.call(`/contracts/${contract.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH', body: { title: 'Renamed' }, headers: { 'if-match': String(contract.version) },
    });
    expect(edit.status).toBe(409);
  });

  it('reject path records a reason (change order)', async () => {
    const contract = await activeContract();
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let co = ((await (await createCO(eng, contract.id, 1000)).json()) as { data: ChangeOrder }).data;
    co = ((await (await coAction(eng, co.id, 'submit', co.version)).json()) as { data: ChangeOrder }).data;
    const rej = await coAction(owner, co.id, 'reject', co.version, { rejectReason: 'Not justified' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: ChangeOrder }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on change-order submit → 409', async () => {
    const contract = await activeContract();
    const eng = await h.token(ENGINEER);
    const co = ((await (await createCO(eng, contract.id, 1000)).json()) as { data: ChangeOrder }).data;
    expect((await coAction(eng, co.id, 'submit', co.version)).status).toBe(201);
    expect((await coAction(eng, co.id, 'submit', co.version)).status).toBe(409);
  });

  it('contract analytics rolls up the client-side revised value and net position', async () => {
    const owner = await h.token(OWNER);
    // An active client contract worth 100000 with a +25000 approved change order.
    const c = await activeContract(100000);
    await approvedCO(c.id, 25000);

    interface KindRollup { count: number; original: number; changeOrders: number; revised: number }
    interface Analytics {
      total: number;
      byStatus: { draft: number; active: number; closed: number; cancelled: number };
      client: KindRollup; subcontract: KindRollup; netPosition: number;
    }
    const res = await h.call(`/contracts/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.client.count).toBeGreaterThanOrEqual(1);
    expect(a.client.revised).toBeGreaterThanOrEqual(125000); // original + approved CO
    expect(a.netPosition).toBe(Math.round((a.client.revised - a.subcontract.revised) * 100) / 100);

    // contract:read gates it — a client is refused.
    expect((await h.call(`/contracts/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s contracts [§15.17]', async () => {
    const res = await h.call(`/contracts?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Contract[] }).data).toHaveLength(0);
  });
});
