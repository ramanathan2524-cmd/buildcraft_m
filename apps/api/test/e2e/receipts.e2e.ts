/**
 * HTTP e2e for client receipts — cash-in against certified RA bills (phase 5,
 * slice 5). Covers the maker-checker approval lifecycle, the "certified bill
 * only" guard, the net-amount cap, settlement summary (received / outstanding),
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

interface Contract { id: string; version: number }
interface RaBill { id: string; status: string; net_amount: string; version: number }
interface Receipt { id: string; number: string; status: string; amount: string; version: number }
interface Settlement { netAmount: string; received: string; outstanding: string; receipts: Receipt[] }

d('HTTP e2e — client receipts (against certified RA bills)', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  async function activeContract(originalValue = 1000000): Promise<Contract> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await h.call('/contracts', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Receipts works', counterparty: 'Client Co', originalValue } })).json()) as { data: Contract }).data;
    return ((await (await h.call(`/contracts/${c.id}/activate`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(c.version) } })).json()) as { data: Contract }).data;
  }
  /** engineer prepares & submits an RA bill; optionally owner certifies it. */
  async function raBill(contractId: string, gross: number, retentionPct = 0, certify = true): Promise<RaBill> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await h.call(`/ra-bills/contracts/${contractId}`, { tok: eng, org: ACME, method: 'POST', body: { description: 'Work', grossAmount: gross, retentionPct } })).json()) as { data: RaBill }).data;
    bill = ((await (await h.call(`/ra-bills/${bill.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(bill.version) } })).json()) as { data: RaBill }).data;
    if (!certify) return bill;
    return ((await (await h.call(`/ra-bills/${bill.id}/certify`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(bill.version) } })).json()) as { data: RaBill }).data;
  }
  async function certifiedBill(gross = 100000, retentionPct = 0): Promise<RaBill> {
    const c = await activeContract();
    return raBill(c.id, gross, retentionPct, true);
  }

  async function createReceipt(tok: string, billId: string, amount: number) {
    return h.call(`/receipts/bills/${billId}`, { tok, org: ACME, method: 'POST', body: { amount, method: 'bank' } });
  }
  async function receiptAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/receipts/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function settlement(tok: string, billId: string): Promise<Settlement> {
    return ((await (await h.call(`/receipts/bills/${billId}`, { tok, org: ACME })).json()) as { data: Settlement }).data;
  }

  it('member with receipt:create records a receipt; client without receipt:read is blocked', async () => {
    const bill = await certifiedBill();
    const res = await createReceipt(await h.token(ENGINEER), bill.id, 10000);
    expect([200, 201]).toContain(res.status);
    const r = ((await res.json()) as { data: Receipt }).data;
    expect(r.status).toBe('draft');
    expect(r.number).toMatch(/^RCP-\d{4}$/);

    const client = await h.call(`/receipts?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('receipts can only be recorded against a certified bill', async () => {
    const c = await activeContract();
    const submittedBill = await raBill(c.id, 50000, 0, false); // submitted, not certified
    expect((await createReceipt(await h.token(ENGINEER), submittedBill.id, 100)).status).toBe(400);
  });

  it('lifecycle: engineer records → owner approves; engineer cannot approve', async () => {
    const bill = await certifiedBill(100000, 0);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    let r = ((await (await createReceipt(eng, bill.id, 40000)).json()) as { data: Receipt }).data;
    r = ((await (await receiptAction(eng, r.id, 'submit', r.version)).json()) as { data: Receipt }).data;
    expect(r.status).toBe('submitted');

    expect((await receiptAction(eng, r.id, 'approve', r.version)).status).toBe(403); // no receipt:approve

    const appr = await receiptAction(owner, r.id, 'approve', r.version);
    expect(appr.status).toBe(201);
    expect(((await appr.json()) as { data: Receipt }).data.status).toBe('approved');

    const s = await settlement(eng, bill.id);
    expect(Number(s.netAmount)).toBe(100000);
    expect(Number(s.received)).toBe(40000);
    expect(Number(s.outstanding)).toBe(60000);
  });

  it('approved receipts may not exceed the bill’s net amount', async () => {
    const bill = await certifiedBill(100000, 0);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    async function recvApprove(amount: number) {
      let r = ((await (await createReceipt(eng, bill.id, amount)).json()) as { data: Receipt }).data;
      r = ((await (await receiptAction(eng, r.id, 'submit', r.version)).json()) as { data: Receipt }).data;
      return receiptAction(owner, r.id, 'approve', r.version);
    }
    expect((await recvApprove(60000)).status).toBe(201);
    expect((await recvApprove(60000)).status).toBe(400); // 60k + 60k > 100k
    expect((await recvApprove(40000)).status).toBe(201); // exact settlement

    const s = await settlement(eng, bill.id);
    expect(Number(s.received)).toBe(100000);
    expect(Number(s.outstanding)).toBe(0);
  });

  it('retention reduces the net that can be received', async () => {
    const bill = await certifiedBill(100000, 10); // net = 90000
    expect(Number(bill.net_amount)).toBe(90000);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let r = ((await (await createReceipt(eng, bill.id, 90001)).json()) as { data: Receipt }).data;
    r = ((await (await receiptAction(eng, r.id, 'submit', r.version)).json()) as { data: Receipt }).data;
    expect((await receiptAction(owner, r.id, 'approve', r.version)).status).toBe(400); // 90001 > net 90000
  });

  it('reject path records a reason', async () => {
    const bill = await certifiedBill();
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let r = ((await (await createReceipt(eng, bill.id, 1000)).json()) as { data: Receipt }).data;
    r = ((await (await receiptAction(eng, r.id, 'submit', r.version)).json()) as { data: Receipt }).data;
    const rej = await receiptAction(owner, r.id, 'reject', r.version, { rejectReason: 'Cheque bounced' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Receipt }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const bill = await certifiedBill();
    const eng = await h.token(ENGINEER);
    const r = ((await (await createReceipt(eng, bill.id, 1000)).json()) as { data: Receipt }).data;
    expect((await receiptAction(eng, r.id, 'submit', r.version)).status).toBe(201);
    expect((await receiptAction(eng, r.id, 'submit', r.version)).status).toBe(409);
  });

  it('collection analytics rolls up approved cash and the method mix', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const bill = await certifiedBill(100000);
    // Record and approve a receipt worth 40000 (bank); maker-checker so eng makes, owner approves.
    let r = ((await (await createReceipt(eng, bill.id, 40000)).json()) as { data: Receipt }).data;
    r = ((await (await receiptAction(eng, r.id, 'submit', r.version)).json()) as { data: Receipt }).data;
    expect((await receiptAction(owner, r.id, 'approve', r.version)).status).toBe(201);

    interface Analytics {
      total: number;
      byStatus: { draft: number; submitted: number; approved: number; rejected: number };
      collected: number; pendingApproval: number; draftValue: number;
      byMethod: { method: string; amount: number; count: number }[];
    }
    const res = await h.call(`/receipts/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byStatus.approved).toBeGreaterThanOrEqual(1);
    expect(a.collected).toBeGreaterThanOrEqual(40000);
    const bank = a.byMethod.find((m) => m.method === 'bank');
    expect(bank).toBeDefined();
    expect(bank!.amount).toBeGreaterThanOrEqual(40000);

    // receipt:read gates it — a client is refused.
    expect((await h.call(`/receipts/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s receipts [§15.17]', async () => {
    const res = await h.call(`/receipts?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Receipt[] }).data).toHaveLength(0);
  });
});
