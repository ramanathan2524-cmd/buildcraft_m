/**
 * HTTP e2e for billing / accounts-payable (phase 5, slice 2): vendor invoices
 * and payments against them. Covers the maker-checker approval lifecycle,
 * immutability of approved invoices, the "approved invoice only" and
 * over-payment guards on payments, settlement summary (paid / outstanding),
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

interface Invoice { id: string; number: string; status: string; amount: string; tax_amount: string; created_by: string | null; approved_by: string | null; version: number }
interface Payment { id: string; number: string; status: string; amount: string; version: number }
interface InvoiceDetail { invoice: Invoice; payments: Payment[]; paid: string; outstanding: string }

d('HTTP e2e — billing (vendor invoices + payments)', () => {
  let h: E2EHarness;
  let vendorId: string;

  beforeAll(async () => {
    h = await createHarness();
    const res = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: 'Billing Test Vendor' } });
    vendorId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createInvoice(tok: string, amount = 1000, taxAmount = 0, description = 'Steel supply') {
    return h.call('/billing/invoices', {
      tok, org: ACME, method: 'POST', body: { projectId: PROJECT, vendorId, description, amount, taxAmount },
    });
  }
  async function invAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/billing/invoices/${id}/${action}`, {
      tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) },
    });
  }
  async function createPayment(tok: string, invoiceId: string, amount: number) {
    return h.call('/billing/payments', { tok, org: ACME, method: 'POST', body: { invoiceId, amount, method: 'bank' } });
  }
  async function payAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/billing/payments/${id}/${action}`, {
      tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) },
    });
  }
  async function detail(tok: string, id: string): Promise<InvoiceDetail> {
    return ((await (await h.call(`/billing/invoices/${id}`, { tok, org: ACME })).json()) as { data: InvoiceDetail }).data;
  }
  /** engineer creates & submits, owner approves — returns the approved invoice. */
  async function approvedInvoice(amount = 1000, taxAmount = 0): Promise<Invoice> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let inv = ((await (await createInvoice(eng, amount, taxAmount)).json()) as { data: Invoice }).data;
    inv = ((await (await invAction(eng, inv.id, 'submit', inv.version)).json()) as { data: Invoice }).data;
    inv = ((await (await invAction(owner, inv.id, 'approve', inv.version)).json()) as { data: Invoice }).data;
    return inv;
  }

  it('project member with invoice:create raises an invoice; client without invoice:read is blocked', async () => {
    const res = await createInvoice(await h.token(ENGINEER), 5000, 900);
    expect([200, 201]).toContain(res.status);
    const inv = ((await res.json()) as { data: Invoice }).data;
    expect(inv.status).toBe('draft');
    expect(inv.number).toMatch(/^INV-\d{4}$/);

    const client = await h.call(`/billing/invoices?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('an unknown vendor is rejected at create time', async () => {
    const res = await h.call('/billing/invoices', {
      tok: await h.token(ENGINEER), org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId: '00000000-0000-0000-0000-000000000000', description: 'x', amount: 1 },
    });
    expect(res.status).toBe(400);
  });

  it('invoice lifecycle: engineer submits → owner approves; engineer cannot approve; cannot approve a draft', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let inv = ((await (await createInvoice(eng)).json()) as { data: Invoice }).data;

    expect((await invAction(owner, inv.id, 'approve', inv.version)).status).toBe(400); // draft

    const sub = await invAction(eng, inv.id, 'submit', inv.version);
    expect(sub.status).toBe(201);
    inv = ((await sub.json()) as { data: Invoice }).data;
    expect(inv.status).toBe('submitted');

    expect((await invAction(eng, inv.id, 'approve', inv.version)).status).toBe(403); // no invoice:approve

    const appr = await invAction(owner, inv.id, 'approve', inv.version);
    expect(appr.status).toBe(201);
    const approved = ((await appr.json()) as { data: Invoice }).data;
    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(OWNER);
  });

  it('approved invoices are immutable (PATCH → 409)', async () => {
    const inv = await approvedInvoice();
    const edit = await h.call(`/billing/invoices/${inv.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH', body: { amount: 1 }, headers: { 'if-match': String(inv.version) },
    });
    expect(edit.status).toBe(409);
  });

  it('a payment can only be recorded against an approved invoice', async () => {
    const inv = ((await (await createInvoice(await h.token(ENGINEER))).json()) as { data: Invoice }).data; // still draft
    const res = await createPayment(await h.token(ENGINEER), inv.id, 100);
    expect(res.status).toBe(400);
  });

  it('payment lifecycle: engineer records → owner approves; engineer cannot approve', async () => {
    const inv = await approvedInvoice(1000, 0);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    let pay = ((await (await createPayment(eng, inv.id, 400)).json()) as { data: Payment }).data;
    expect(pay.status).toBe('draft');
    expect(pay.number).toMatch(/^PAY-\d{4}$/);

    pay = ((await (await payAction(eng, pay.id, 'submit', pay.version)).json()) as { data: Payment }).data;
    expect(pay.status).toBe('submitted');

    expect((await payAction(eng, pay.id, 'approve', pay.version)).status).toBe(403); // no payment:approve

    const appr = await payAction(owner, pay.id, 'approve', pay.version);
    expect(appr.status).toBe(201);
    expect(((await appr.json()) as { data: Payment }).data.status).toBe('approved');

    const det = await detail(eng, inv.id);
    expect(Number(det.paid)).toBe(400);
    expect(Number(det.outstanding)).toBe(600);
  });

  it('partial payments settle an invoice; an approved payment may not exceed the outstanding balance', async () => {
    const inv = await approvedInvoice(1000, 0);
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    async function payApprove(amount: number) {
      let p = ((await (await createPayment(eng, inv.id, amount)).json()) as { data: Payment }).data;
      p = ((await (await payAction(eng, p.id, 'submit', p.version)).json()) as { data: Payment }).data;
      return payAction(owner, p.id, 'approve', p.version);
    }

    expect((await payApprove(600)).status).toBe(201);
    expect((await payApprove(600)).status).toBe(400); // 600 + 600 > 1000 → over-payment blocked
    expect((await payApprove(400)).status).toBe(201); // 600 + 400 = 1000 → exact settlement

    const det = await detail(eng, inv.id);
    expect(Number(det.paid)).toBe(1000);
    expect(Number(det.outstanding)).toBe(0);
  });

  it('reject path records a reason (invoice)', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let inv = ((await (await createInvoice(eng)).json()) as { data: Invoice }).data;
    inv = ((await (await invAction(eng, inv.id, 'submit', inv.version)).json()) as { data: Invoice }).data;
    const rej = await invAction(owner, inv.id, 'reject', inv.version, { rejectReason: 'Price mismatch' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Invoice }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on invoice submit → 409', async () => {
    const eng = await h.token(ENGINEER);
    const inv = ((await (await createInvoice(eng)).json()) as { data: Invoice }).data;
    expect((await invAction(eng, inv.id, 'submit', inv.version)).status).toBe(201);
    expect((await invAction(eng, inv.id, 'submit', inv.version)).status).toBe(409);
  });

  it('AP aging reports approved invoices as outstanding liabilities', async () => {
    const owner = await h.token(OWNER);
    // An approved invoice with no payment is a fully-outstanding liability.
    await approvedInvoice(7000, 1260); // net 8260 (no TDS)

    interface Bucket { amount: number; count: number }
    interface Aging {
      approvedCount: number; totalPayable: number; totalPaid: number; outstanding: number;
      overdueOutstanding: number; fullyPaid: number; partiallyPaid: number; unpaid: number;
      aging: { current: Bucket; d1_30: Bucket; d31_60: Bucket; d60plus: Bucket };
    }
    const res = await h.call(`/billing/aging?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Aging }).data;
    expect(a.approvedCount).toBeGreaterThanOrEqual(1);
    expect(a.totalPayable).toBeGreaterThanOrEqual(8260);
    expect(a.outstanding).toBeGreaterThanOrEqual(8260);
    expect(a.unpaid).toBeGreaterThanOrEqual(1);
    // outstanding splits across the four buckets consistently
    const bucketSum = a.aging.current.amount + a.aging.d1_30.amount + a.aging.d31_60.amount + a.aging.d60plus.amount;
    expect(Math.round(bucketSum * 100) / 100).toBe(a.outstanding);

    // invoice:read gates it — a client (no invoice:read) is refused.
    expect((await h.call('/billing/aging', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s invoices or payments [§15.17]', async () => {
    const g = await h.token(GLOBEX_OWNER);
    const inv = await h.call(`/billing/invoices?projectId=${PROJECT}`, { tok: g, org: GLOBEX });
    expect(inv.status).toBe(200);
    expect(((await inv.json()) as { data: Invoice[] }).data).toHaveLength(0);

    const pay = await h.call(`/billing/payments?projectId=${PROJECT}`, { tok: g, org: GLOBEX });
    expect(((await pay.json()) as { data: Payment[] }).data).toHaveLength(0);
  });
});
