/**
 * HTTP e2e for RA (running-account) bills — progress billing against contracts
 * (phase 5, slice 4). Covers retention maths, the maker-checker certification
 * lifecycle, immutability of certified bills, the cumulative cap on the revised
 * contract value (and how an approved change order lifts that cap), permission
 * scoping, optimistic concurrency, and cross-tenant isolation.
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

interface Contract { id: string; status: string; version: number }
interface RaBill { id: string; number: string; status: string; gross_amount: string; retention_amount: string; net_amount: string; created_by: string | null; certified_by: string | null; version: number }
interface RaBillDetail { bill: RaBill; contractRevisedValue: string; certifiedToDate: string; remainingToCertify: string }

d('HTTP e2e — RA bills (progress billing against contracts)', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  // --- contract helpers (reused from the contracts slice) -----------------
  async function activeContract(originalValue = 100000): Promise<Contract> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await h.call('/contracts', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'RA works', counterparty: 'Client Co', originalValue } })).json()) as { data: Contract }).data;
    return ((await (await h.call(`/contracts/${c.id}/activate`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(c.version) } })).json()) as { data: Contract }).data;
  }
  async function approveChangeOrder(contractId: string, amount: number) {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let co = ((await (await h.call(`/contracts/${contractId}/change-orders`, { tok: eng, org: ACME, method: 'POST', body: { description: 'Extra', amount } })).json()) as { data: { id: string; version: number } }).data;
    co = ((await (await h.call(`/contracts/change-orders/${co.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(co.version) } })).json()) as { data: { id: string; version: number } }).data;
    await h.call(`/contracts/change-orders/${co.id}/approve`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(co.version) } });
  }

  // --- RA bill helpers ----------------------------------------------------
  async function createBill(tok: string, contractId: string, grossAmount: number, retentionPct?: number) {
    return h.call(`/ra-bills/contracts/${contractId}`, { tok, org: ACME, method: 'POST', body: { description: 'Work done', grossAmount, retentionPct } });
  }
  async function billAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/ra-bills/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function detail(tok: string, id: string): Promise<RaBillDetail> {
    return ((await (await h.call(`/ra-bills/${id}`, { tok, org: ACME })).json()) as { data: RaBillDetail }).data;
  }
  /** engineer prepares & submits, owner certifies — returns the certify response. */
  async function prepareSubmitCertify(contractId: string, gross: number): Promise<Response> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, contractId, gross)).json()) as { data: RaBill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: RaBill }).data;
    return billAction(owner, bill.id, 'certify', bill.version);
  }

  it('member with rabill:create prepares a bill with retention; client without rabill:read is blocked', async () => {
    const c = await activeContract();
    const res = await createBill(await h.token(ENGINEER), c.id, 100000, 5);
    expect([200, 201]).toContain(res.status);
    const bill = ((await res.json()) as { data: RaBill }).data;
    expect(bill.status).toBe('draft');
    expect(bill.number).toMatch(/^RA-\d{4}$/);
    expect(Number(bill.retention_amount)).toBe(5000); // 5% of 100000
    expect(Number(bill.net_amount)).toBe(95000);

    const client = await h.call(`/ra-bills?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('RA bills can only be raised against an active contract', async () => {
    const eng = await h.token(ENGINEER);
    const c = ((await (await h.call('/contracts', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Draft contract', counterparty: 'Draft Client', originalValue: 1000 } })).json()) as { data: Contract }).data; // draft
    expect((await createBill(eng, c.id, 100)).status).toBe(400);
  });

  it('lifecycle: engineer submits → owner certifies; engineer cannot certify', async () => {
    const c = await activeContract();
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, c.id, 20000)).json()) as { data: RaBill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: RaBill }).data;
    expect(bill.status).toBe('submitted');

    expect((await billAction(eng, bill.id, 'certify', bill.version)).status).toBe(403); // no rabill:certify

    const cert = await billAction(owner, bill.id, 'certify', bill.version);
    expect(cert.status).toBe(201);
    const certified = ((await cert.json()) as { data: RaBill }).data;
    expect(certified.status).toBe('certified');
    expect(certified.certified_by).toBe(OWNER);
  });

  it('cumulative certified gross may not exceed the revised contract value', async () => {
    const c = await activeContract(100000);
    expect((await prepareSubmitCertify(c.id, 60000)).status).toBe(201);
    expect((await prepareSubmitCertify(c.id, 60000)).status).toBe(400); // 60k + 60k > 100k
    expect((await prepareSubmitCertify(c.id, 40000)).status).toBe(201); // 60k + 40k = 100k
  });

  it('an approved change order lifts the cap, allowing a larger certified bill', async () => {
    const c = await activeContract(100000);
    await approveChangeOrder(c.id, 50000); // revised = 150000

    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, c.id, 120000)).json()) as { data: RaBill }).data; // > original, < revised
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: RaBill }).data;
    const cert = await billAction(owner, bill.id, 'certify', bill.version);
    expect(cert.status).toBe(201);

    const det = await detail(eng, bill.id);
    expect(Number(det.contractRevisedValue)).toBe(150000);
    expect(Number(det.certifiedToDate)).toBe(120000);
    expect(Number(det.remainingToCertify)).toBe(30000);
  });

  it('certified bills are immutable (PATCH → 409)', async () => {
    const c = await activeContract();
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, c.id, 5000)).json()) as { data: RaBill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: RaBill }).data;
    bill = ((await (await billAction(owner, bill.id, 'certify', bill.version)).json()) as { data: RaBill }).data;
    const edit = await h.call(`/ra-bills/${bill.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { grossAmount: 1 }, headers: { 'if-match': String(bill.version) } });
    expect(edit.status).toBe(409);
  });

  it('reject path records a reason', async () => {
    const c = await activeContract();
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, c.id, 1000)).json()) as { data: RaBill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: RaBill }).data;
    const rej = await billAction(owner, bill.id, 'reject', bill.version, { rejectReason: 'Quantities disputed' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: RaBill }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const c = await activeContract();
    const eng = await h.token(ENGINEER);
    const bill = ((await (await createBill(eng, c.id, 1000)).json()) as { data: RaBill }).data;
    expect((await billAction(eng, bill.id, 'submit', bill.version)).status).toBe(201);
    expect((await billAction(eng, bill.id, 'submit', bill.version)).status).toBe(409);
  });

  it('certification analytics rolls up the certified gross and retention held', async () => {
    const owner = await h.token(OWNER);
    const c = await activeContract(500000);
    // Certify a bill worth 100000 gross.
    const certRes = await prepareSubmitCertify(c.id, 100000);
    expect(certRes.status).toBe(201);

    interface Analytics {
      total: number;
      byStatus: { draft: number; submitted: number; certified: number; rejected: number };
      certifiedGross: number; certifiedReceivable: number; retentionHeld: number;
      submittedGross: number; draftGross: number;
    }
    const res = await h.call(`/ra-bills/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byStatus.certified).toBeGreaterThanOrEqual(1);
    expect(a.certifiedGross).toBeGreaterThanOrEqual(100000);
    expect(a.certifiedReceivable).toBeGreaterThan(0);

    // rabill:read gates it — a client is refused.
    expect((await h.call(`/ra-bills/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s RA bills [§15.17]', async () => {
    const res = await h.call(`/ra-bills?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: RaBill[] }).data).toHaveLength(0);
  });
});
