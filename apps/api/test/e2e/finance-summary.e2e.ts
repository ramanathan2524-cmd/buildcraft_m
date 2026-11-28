/**
 * HTTP e2e for the project financial summary (phase 5, slice 6): a read-only
 * rollup across every finance module. Because the summary aggregates ALL of a
 * project's financial records — and other e2e files write to the same project —
 * this asserts on the DELTA it produces (baseline → after a known set of
 * records), which is robust to whatever else the suite has created.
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

interface Summary {
  budget: { budgeted: string; actualCost: string; variance: string };
  commitments: { issuedPoTotal: string };
  payable: { invoicedApproved: string; paid: string; outstanding: string };
  contracts: { originalValue: string; approvedChangeOrders: string; revisedValue: string };
  receivable: { certifiedGross: string; certifiedNet: string; received: string; outstanding: string };
  profitability: { revenueCertified: string; costToDate: string; grossProfit: string; marginPct: string };
  cash: { cashIn: string; cashOut: string; net: string };
}

d('HTTP e2e — project financial summary (rollup)', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = async (r: Response) => ((await r.json()) as { data: unknown }).data as never;
  async function summary(tok: string, org = ACME, project = PROJECT): Promise<Summary> {
    return json(await h.call(`/finance/summary?projectId=${project}`, { tok, org }));
  }

  it('aggregates records from every finance module into the right buckets', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const post = (tok: string, path: string, body?: object, ifMatch?: number) =>
      h.call(path, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: ifMatch !== undefined ? { 'if-match': String(ifMatch) } : undefined });

    const before = await summary(eng);

    // Budget + an approved expense (cost = 50000 on a fresh cost code, budget 200000).
    const costCode = ((await (await h.call('/finance/cost-codes', { tok: owner, org: ACME, method: 'POST', body: { code: `BUD-${Date.now()}`, name: 'Budget CC' } })).json()) as { data: { id: string } }).data;
    await h.call('/finance/budget', { tok: owner, org: ACME, method: 'PUT', body: { projectId: PROJECT, costCodeId: costCode.id, amount: 200000 } });
    let exp = ((await (await post(eng, '/finance/expenses', { projectId: PROJECT, costCodeId: costCode.id, description: 'Labour', amount: 50000 })).json()) as { data: { id: string; version: number } }).data;
    exp = ((await (await post(eng, `/finance/expenses/${exp.id}/submit`, {}, exp.version)).json()) as { data: { id: string; version: number } }).data;
    await post(owner, `/finance/expenses/${exp.id}/approve`, {}, exp.version);

    // Vendor, an issued PO (40000), an approved invoice (30000) + payment (20000).
    const vendor = ((await (await h.call('/vendors', { tok: owner, org: ACME, method: 'POST', body: { name: `Summary Vendor ${Date.now()}` } })).json()) as { data: { id: string } }).data;
    let po = ((await (await h.call('/purchase-orders', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, vendorId: vendor.id, items: [{ description: 'Cement', quantity: 1, unit: 'nos', unitPrice: 40000 }] } })).json()) as { data: { id: string; version: number } }).data;
    await post(owner, `/purchase-orders/${po.id}/issue`, {}, po.version);
    let inv = ((await (await post(eng, '/billing/invoices', { projectId: PROJECT, vendorId: vendor.id, description: 'Supply', amount: 30000, taxAmount: 0 })).json()) as { data: { id: string; version: number } }).data;
    inv = ((await (await post(eng, `/billing/invoices/${inv.id}/submit`, {}, inv.version)).json()) as { data: { id: string; version: number } }).data;
    inv = ((await (await post(owner, `/billing/invoices/${inv.id}/approve`, {}, inv.version)).json()) as { data: { id: string; version: number } }).data;
    let pay = ((await (await post(eng, '/billing/payments', { invoiceId: inv.id, amount: 20000 })).json()) as { data: { id: string; version: number } }).data;
    pay = ((await (await post(eng, `/billing/payments/${pay.id}/submit`, {}, pay.version)).json()) as { data: { id: string; version: number } }).data;
    await post(owner, `/billing/payments/${pay.id}/approve`, {}, pay.version);

    // Contract (500000) + approved change order (+50000) → revised 550000.
    let con = ((await (await post(eng, '/contracts', { projectId: PROJECT, title: 'Summary contract', counterparty: 'Client Co', originalValue: 500000 })).json()) as { data: { id: string; version: number } }).data;
    con = ((await (await post(owner, `/contracts/${con.id}/activate`, {}, con.version)).json()) as { data: { id: string; version: number } }).data;
    let co = ((await (await post(eng, `/contracts/${con.id}/change-orders`, { description: 'Extra', amount: 50000 })).json()) as { data: { id: string; version: number } }).data;
    co = ((await (await post(eng, `/contracts/change-orders/${co.id}/submit`, {}, co.version)).json()) as { data: { id: string; version: number } }).data;
    await post(owner, `/contracts/change-orders/${co.id}/approve`, {}, co.version);

    // Certified RA bill (gross 100000, 10% retention → net 90000) + receipt 60000.
    let bill = ((await (await post(eng, `/ra-bills/contracts/${con.id}`, { description: 'RA1', grossAmount: 100000, retentionPct: 10 })).json()) as { data: { id: string; version: number } }).data;
    bill = ((await (await post(eng, `/ra-bills/${bill.id}/submit`, {}, bill.version)).json()) as { data: { id: string; version: number } }).data;
    bill = ((await (await post(owner, `/ra-bills/${bill.id}/certify`, {}, bill.version)).json()) as { data: { id: string; version: number } }).data;
    let rcp = ((await (await post(eng, `/receipts/bills/${bill.id}`, { amount: 60000 })).json()) as { data: { id: string; version: number } }).data;
    rcp = ((await (await post(eng, `/receipts/${rcp.id}/submit`, {}, rcp.version)).json()) as { data: { id: string; version: number } }).data;
    await post(owner, `/receipts/${rcp.id}/approve`, {}, rcp.version);

    const after = await summary(eng);
    const delta = (a: string, b: string) => Number(a) - Number(b);

    expect(delta(after.budget.budgeted, before.budget.budgeted)).toBe(200000);
    expect(delta(after.budget.actualCost, before.budget.actualCost)).toBe(50000);
    expect(delta(after.commitments.issuedPoTotal, before.commitments.issuedPoTotal)).toBe(40000);
    expect(delta(after.payable.invoicedApproved, before.payable.invoicedApproved)).toBe(30000);
    expect(delta(after.payable.paid, before.payable.paid)).toBe(20000);
    expect(delta(after.payable.outstanding, before.payable.outstanding)).toBe(10000);
    expect(delta(after.contracts.revisedValue, before.contracts.revisedValue)).toBe(550000);
    expect(delta(after.receivable.certifiedGross, before.receivable.certifiedGross)).toBe(100000);
    expect(delta(after.receivable.certifiedNet, before.receivable.certifiedNet)).toBe(90000);
    expect(delta(after.receivable.received, before.receivable.received)).toBe(60000);
    expect(delta(after.receivable.outstanding, before.receivable.outstanding)).toBe(30000);
    expect(delta(after.cash.cashIn, before.cash.cashIn)).toBe(60000);
    expect(delta(after.cash.cashOut, before.cash.cashOut)).toBe(20000);
    expect(delta(after.cash.net, before.cash.net)).toBe(40000);
  });

  it('requires finance:read (client is blocked)', async () => {
    const res = await h.call(`/finance/summary?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(res.status).toBe(403);
  });

  it('is tenant-scoped: another org sees zeros for this project [§15.17]', async () => {
    const s = await summary(await h.token(GLOBEX_OWNER), GLOBEX, PROJECT);
    expect(Number(s.receivable.certifiedGross)).toBe(0);
    expect(Number(s.payable.invoicedApproved)).toBe(0);
    expect(Number(s.contracts.revisedValue)).toBe(0);
  });
});
