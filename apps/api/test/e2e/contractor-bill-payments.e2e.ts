/**
 * HTTP e2e for contractor-bill payments — cash-out against certified
 * contractor bills (phase 5, slice 11), the payable-side mirror of client
 * receipts. Against a real database through the restricted runtime role:
 *   • a payment can only be recorded against a CERTIFIED bill;
 *   • maker-checker lifecycle (creator submits, a different user approves;
 *     creator cannot approve);
 *   • Σ approved payments is capped at the bill's net payable (gross + GST −
 *     retention − TDS) — a payment over it is blocked, exact settlement allowed;
 *   • settlement summary (paid / outstanding), optimistic concurrency and
 *     cross-tenant isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Bill { id: string; status: string; net_payable: string; version: number }
interface Payment { id: string; number: string; status: string; amount: string; version: number }
interface Settlement { netPayable: string; paid: string; outstanding: string; payments: Payment[] }

d('HTTP e2e — contractor-bill payments', () => {
  let h: E2EHarness;
  let vendorId: string;

  beforeAll(async () => {
    h = await createHarness();
    const res = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: 'Sub Payments Co' } });
    vendorId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  /** A certified contractor bill (engineer prepares & submits, owner certifies). */
  async function certifiedBill(body: Record<string, unknown>): Promise<Bill> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await h.call(`/contractor-bills/projects/${PROJECT}`, { tok: eng, org: ACME, method: 'POST', body: { vendorId, description: 'Work', ...body } })).json()) as { data: Bill }).data;
    bill = ((await (await h.call(`/contractor-bills/${bill.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(bill.version) } })).json()) as { data: Bill }).data;
    return ((await (await h.call(`/contractor-bills/${bill.id}/certify`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(bill.version) } })).json()) as { data: Bill }).data;
  }
  async function createPayment(tok: string, billId: string, amount: number) {
    return h.call(`/contractor-bills/${billId}/payments`, { tok, org: ACME, method: 'POST', body: { amount, method: 'bank' } });
  }
  async function payAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/contractor-bills/payments/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function settlement(billId: string): Promise<Settlement> {
    return ((await (await h.call(`/contractor-bills/${billId}/settlement`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: Settlement }).data;
  }

  it('a payment can only be recorded against a certified bill', async () => {
    const eng = await h.token(ENGINEER);
    const draft = ((await (await h.call(`/contractor-bills/projects/${PROJECT}`, { tok: eng, org: ACME, method: 'POST', body: { vendorId, description: 'Draft', grossAmount: 1000 } })).json()) as { data: Bill }).data;
    expect((await createPayment(eng, draft.id, 100)).status).toBe(400);
  });

  it('payment lifecycle: engineer records → owner approves; engineer cannot approve', async () => {
    // net payable = 1000 (no GST/TDS/retention).
    const bill = await certifiedBill({ grossAmount: 1000 });
    expect(Number(bill.net_payable)).toBe(1000);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    let pay = ((await (await createPayment(eng, bill.id, 400)).json()) as { data: Payment }).data;
    expect(pay.status).toBe('draft');
    expect(pay.number).toMatch(/^CBP-\d{4}$/);

    pay = ((await (await payAction(eng, pay.id, 'submit', pay.version)).json()) as { data: Payment }).data;
    expect(pay.status).toBe('submitted');
    expect((await payAction(eng, pay.id, 'approve', pay.version)).status).toBe(403); // no payment:approve

    const appr = await payAction(owner, pay.id, 'approve', pay.version);
    expect(appr.status).toBe(201);
    expect(((await appr.json()) as { data: Payment }).data.status).toBe('approved');

    const s = await settlement(bill.id);
    expect(Number(s.paid)).toBe(400);
    expect(Number(s.outstanding)).toBe(600);
  });

  it('Σ approved payments may not exceed the net payable; exact settlement is allowed', async () => {
    // gross 100000, retention 10% = 10000, inter GST 18% = 18000, TDS 2% = 2000
    // → net payable = 100000 + 18000 − 10000 − 2000 = 106000.
    const bill = await certifiedBill({ grossAmount: 100000, retentionPct: 10, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 });
    expect(Number(bill.net_payable)).toBe(106000);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    async function payApprove(amount: number) {
      let p = ((await (await createPayment(eng, bill.id, amount)).json()) as { data: Payment }).data;
      p = ((await (await payAction(eng, p.id, 'submit', p.version)).json()) as { data: Payment }).data;
      return payAction(owner, p.id, 'approve', p.version);
    }

    expect((await payApprove(100000)).status).toBe(201);
    expect((await payApprove(10000)).status).toBe(400); // 100000 + 10000 > 106000
    expect((await payApprove(6000)).status).toBe(201); // 100000 + 6000 = 106000 exact
    const s = await settlement(bill.id);
    expect(Number(s.paid)).toBe(106000);
    expect(Number(s.outstanding)).toBe(0);
  });

  it('reject records a reason; stale If-Match on submit → 409', async () => {
    const bill = await certifiedBill({ grossAmount: 5000 });
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let pay = ((await (await createPayment(eng, bill.id, 1000)).json()) as { data: Payment }).data;
    pay = ((await (await payAction(eng, pay.id, 'submit', pay.version)).json()) as { data: Payment }).data;
    const rej = await payAction(owner, pay.id, 'reject', pay.version, { rejectReason: 'Bank details pending' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Payment }).data.status).toBe('rejected');

    const p2 = ((await (await createPayment(eng, bill.id, 500)).json()) as { data: Payment }).data;
    expect((await payAction(eng, p2.id, 'submit', p2.version)).status).toBe(201);
    expect((await payAction(eng, p2.id, 'submit', p2.version)).status).toBe(409); // stale
  });

  it('another tenant cannot see this org’s contractor-bill payments [§15.17]', async () => {
    const res = await h.call(`/contractor-bills/payments?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Payment[] }).data).toHaveLength(0);
  });
});
