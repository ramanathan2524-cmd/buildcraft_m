/**
 * HTTP e2e for GST/TDS on RA bills (phase 5, slice 9) — the accounts-receivable
 * counterpart of tax.e2e.ts. Against a real database through the restricted
 * runtime role, it covers:
 *   • output GST stored as an intra (CGST/SGST) or inter (IGST) split that
 *     reconciles to gst_amount;
 *   • net_receivable = gross + output GST − retention − TDS withheld by client,
 *     and the tax-invoice value (gross + GST) surfaced on the detail;
 *   • receipts (0022) settling against that net_receivable — a receipt above it
 *     is blocked at approval, up to it is allowed;
 *   • the project GST position (output − input) and TDS flows moving by exactly
 *     the certified RA bill's / approved vendor invoice's contribution.
 *
 * Totals are asserted as deltas because other tests share this project.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Contract { id: string; version: number }
interface RaBill {
  id: string; number: string; status: string; gross_amount: string;
  retention_amount: string; net_amount: string; gst_treatment: string;
  cgst: string; sgst: string; igst: string; gst_amount: string;
  tds_amount: string; net_receivable: string; version: number;
}
interface RaBillDetail { bill: RaBill; taxInvoiceValue: string; contractRevisedValue: string }
interface Settlement { netAmount: string; received: string; outstanding: string }
interface GstPosition {
  outputGst: { cgst: string; sgst: string; igst: string; total: string };
  inputGst: { cgst: string; sgst: string; igst: string; total: string };
  netGstPayable: string;
  tds: { payableToGovt: string; creditReceivable: string };
}

d('HTTP e2e — GST/TDS on RA bills + project GST position', () => {
  let h: E2EHarness;
  let vendorId: string;
  beforeAll(async () => {
    h = await createHarness();
    const res = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: 'RA-tax Vendor' } });
    vendorId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  async function activeContract(originalValue = 1_000_000): Promise<Contract> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await h.call('/contracts', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'RA tax works', counterparty: 'Client Co', originalValue } })).json()) as { data: Contract }).data;
    return ((await (await h.call(`/contracts/${c.id}/activate`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(c.version) } })).json()) as { data: Contract }).data;
  }
  async function createBill(contractId: string, body: Record<string, unknown>): Promise<RaBill> {
    const res = await h.call(`/ra-bills/contracts/${contractId}`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { description: 'Work done', ...body } });
    expect([200, 201]).toContain(res.status);
    return ((await res.json()) as { data: RaBill }).data;
  }
  async function certify(bill: RaBill): Promise<RaBill> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const sub = ((await (await h.call(`/ra-bills/${bill.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(bill.version) } })).json()) as { data: RaBill }).data;
    return ((await (await h.call(`/ra-bills/${sub.id}/certify`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(sub.version) } })).json()) as { data: RaBill }).data;
  }
  async function detail(id: string): Promise<RaBillDetail> {
    return ((await (await h.call(`/ra-bills/${id}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: RaBillDetail }).data;
  }
  async function settlement(id: string): Promise<Settlement> {
    return ((await (await h.call(`/receipts/bills/${id}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: Settlement }).data;
  }
  async function gstPosition(): Promise<GstPosition> {
    return ((await (await h.call(`/finance/gst-position?projectId=${PROJECT}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: GstPosition }).data;
  }
  /** approved vendor invoice with input GST (for the position netting). */
  async function approvedVendorInvoice(amount: number, gstRate: number, treatment: 'intra' | 'inter') {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let inv = ((await (await h.call('/billing/invoices', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, vendorId, description: 'Input', amount, gstRate, gstTreatment: treatment } })).json()) as { data: { id: string; version: number } }).data;
    inv = ((await (await h.call(`/billing/invoices/${inv.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(inv.version) } })).json()) as { data: { id: string; version: number } }).data;
    await h.call(`/billing/invoices/${inv.id}/approve`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(inv.version) } });
  }

  it('intra-state output GST is stored as an equal CGST/SGST split reconciling to gst_amount', async () => {
    const c = await activeContract();
    const bill = await createBill(c.id, { grossAmount: 100000, gstRate: 18, gstTreatment: 'intra' });
    expect(Number(bill.cgst)).toBe(9000);
    expect(Number(bill.sgst)).toBe(9000);
    expect(Number(bill.gst_amount)).toBe(18000);
    expect(Number(bill.net_receivable)).toBe(118000); // 100000 + 18000 − 0 − 0
  });

  it('inter-state GST + retention + client TDS compute the net receivable; detail shows the tax-invoice value', async () => {
    const c = await activeContract();
    // gross 100000, retention 5% = 5000, IGST 18% = 18000, TDS 2% = 2000.
    const bill = await createBill(c.id, { grossAmount: 100000, retentionPct: 5, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 });
    expect(Number(bill.igst)).toBe(18000);
    expect(Number(bill.retention_amount)).toBe(5000);
    expect(Number(bill.tds_amount)).toBe(2000);
    expect(Number(bill.net_amount)).toBe(95000); // gross − retention (unchanged semantics)
    expect(Number(bill.net_receivable)).toBe(111000); // 100000 + 18000 − 5000 − 2000
    const det = await detail(bill.id);
    expect(Number(det.taxInvoiceValue)).toBe(118000); // gross + GST
  });

  it('receipts settle against the net receivable (GST-inclusive, net of retention & TDS)', async () => {
    const c = await activeContract();
    const bill = await certify(await createBill(c.id, { grossAmount: 100000, retentionPct: 5, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 }));
    expect(bill.status).toBe('certified');
    const s0 = await settlement(bill.id);
    expect(Number(s0.netAmount)).toBe(111000);

    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    async function receiptApprove(amount: number) {
      let r = ((await (await h.call(`/receipts/bills/${bill.id}`, { tok: eng, org: ACME, method: 'POST', body: { amount, method: 'bank' } })).json()) as { data: { id: string; version: number } }).data;
      r = ((await (await h.call(`/receipts/${r.id}/submit`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(r.version) } })).json()) as { data: { id: string; version: number } }).data;
      return h.call(`/receipts/${r.id}/approve`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(r.version) } });
    }
    expect((await receiptApprove(111001)).status).toBe(400); // just over the net receivable
    expect((await receiptApprove(111000)).status).toBe(201); // exact settlement
    expect(Number((await settlement(bill.id)).outstanding)).toBe(0);
  });

  it('the project GST position nets output (RA bills) against input (vendor invoices) and tracks both TDS flows', async () => {
    const before = await gstPosition();
    const c = await activeContract();
    // Output: certified RA bill, IGST 18% on 100000 = 18000; client TDS 2% = 2000.
    await certify(await createBill(c.id, { grossAmount: 100000, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 }));
    // Input: approved vendor invoice, intra GST 18% on 50000 = 9000 (CGST+SGST).
    await approvedVendorInvoice(50000, 18, 'intra');
    const after = await gstPosition();

    const d2 = (a: string, b: string) => Number((Number(b) - Number(a)).toFixed(2));
    expect(d2(before.outputGst.total, after.outputGst.total)).toBe(18000);
    expect(d2(before.outputGst.igst, after.outputGst.igst)).toBe(18000);
    expect(d2(before.inputGst.total, after.inputGst.total)).toBe(9000);
    expect(d2(before.inputGst.cgst, after.inputGst.cgst)).toBe(4500);
    expect(d2(before.inputGst.sgst, after.inputGst.sgst)).toBe(4500);
    // net GST payable rises by output − input = 18000 − 9000 = 9000.
    expect(d2(before.netGstPayable, after.netGstPayable)).toBe(9000);
    expect(d2(before.tds.creditReceivable, after.tds.creditReceivable)).toBe(2000); // client withheld from us
  });

  it('editing a draft recomputes the stored split and net receivable', async () => {
    const c = await activeContract();
    const bill = await createBill(c.id, { grossAmount: 100000, gstRate: 18, gstTreatment: 'intra' });
    const res = await h.call(`/ra-bills/${bill.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH',
      body: { grossAmount: 200000, gstRate: 12, gstTreatment: 'inter', retentionPct: 10 }, headers: { 'if-match': String(bill.version) },
    });
    expect(res.status).toBe(200);
    const edited = ((await res.json()) as { data: RaBill }).data;
    expect(Number(edited.igst)).toBe(24000); // 12% of 200000
    expect(Number(edited.cgst)).toBe(0);
    expect(Number(edited.retention_amount)).toBe(20000); // 10% of 200000
    expect(Number(edited.net_receivable)).toBe(204000); // 200000 + 24000 − 20000 − 0
  });
});
