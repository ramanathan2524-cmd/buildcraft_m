/**
 * HTTP e2e for GST/TDS on vendor invoices (phase 5, slice 8). Builds on the
 * billing module (0019) and covers, against a real database through the
 * restricted runtime role:
 *   • intra-state GST stored as an equal CGST/SGST split that reconciles to
 *     tax_amount, and inter-state GST stored as IGST;
 *   • TDS withheld at source: the vendor's net payable is gross − TDS, and a
 *     payment that exceeds the net (even though it is below the gross) is
 *     blocked at approval;
 *   • the invoice detail exposes gross / tds / netPayable;
 *   • the per-project tax-summary rollup (GST input split, TDS by section,
 *     totals) moves by exactly the approved invoices' contribution.
 *
 * Totals are asserted as deltas because other billing tests share this project.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Invoice {
  id: string; number: string; status: string;
  amount: string; tax_amount: string; gst_treatment: string;
  cgst: string; sgst: string; igst: string;
  tds_section: string | null; tds_rate: string; tds_amount: string;
  created_by: string | null; version: number;
}
interface InvoiceDetail { invoice: Invoice; gross: string; tds: string; netPayable: string; paid: string; outstanding: string }
interface TaxSummary {
  taxable: string;
  gstInput: { cgst: string; sgst: string; igst: string; total: string };
  tdsBySection: Array<{ section: string; base: string; amount: string }>;
  tdsTotal: string;
  gross: string;
  netPayable: string;
}

d('HTTP e2e — GST/TDS on vendor invoices', () => {
  let h: E2EHarness;
  let vendorId: string;

  beforeAll(async () => {
    h = await createHarness();
    const res = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: 'Tax Test Vendor' } });
    vendorId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createInvoice(body: Record<string, unknown>): Promise<Invoice> {
    const res = await h.call('/billing/invoices', {
      tok: await h.token(ENGINEER), org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId, description: 'Tax slice', amount: 1000, ...body },
    });
    expect([200, 201]).toContain(res.status);
    return ((await res.json()) as { data: Invoice }).data;
  }
  async function invAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/billing/invoices/${id}/${action}`, {
      tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) },
    });
  }
  async function approve(inv: Invoice): Promise<Invoice> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const submitted = ((await (await invAction(eng, inv.id, 'submit', inv.version)).json()) as { data: Invoice }).data;
    return ((await (await invAction(owner, submitted.id, 'approve', submitted.version)).json()) as { data: Invoice }).data;
  }
  async function detail(id: string): Promise<InvoiceDetail> {
    return ((await (await h.call(`/billing/invoices/${id}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: InvoiceDetail }).data;
  }
  async function createPayment(invoiceId: string, amount: number) {
    return h.call('/billing/payments', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { invoiceId, amount, method: 'bank' } });
  }
  async function summary(): Promise<TaxSummary> {
    return ((await (await h.call(`/billing/tax-summary?projectId=${PROJECT}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: TaxSummary }).data;
  }

  it('intra-state GST is stored as an equal CGST/SGST split reconciling to tax_amount', async () => {
    const inv = await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'intra' });
    expect(inv.gst_treatment).toBe('intra');
    expect(Number(inv.cgst)).toBe(90);
    expect(Number(inv.sgst)).toBe(90);
    expect(Number(inv.igst)).toBe(0);
    expect(Number(inv.tax_amount)).toBe(180);
    expect(Number(inv.cgst) + Number(inv.sgst) + Number(inv.igst)).toBe(Number(inv.tax_amount));
  });

  it('inter-state GST is stored as IGST', async () => {
    const inv = await createInvoice({ amount: 2000, gstRate: 18, gstTreatment: 'inter' });
    expect(Number(inv.igst)).toBe(360);
    expect(Number(inv.cgst)).toBe(0);
    expect(Number(inv.tax_amount)).toBe(360);
  });

  it('TDS reduces the net payable; the detail exposes gross / tds / netPayable', async () => {
    // taxable 1000, GST 18% inter = 180 → gross 1180; TDS 194C @2% of 1000 = 20.
    const inv = await approve(await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 }));
    expect(inv.status).toBe('approved');
    expect(Number(inv.tds_amount)).toBe(20);
    const det = await detail(inv.id);
    expect(Number(det.gross)).toBe(1180);
    expect(Number(det.tds)).toBe(20);
    expect(Number(det.netPayable)).toBe(1160);
    expect(Number(det.outstanding)).toBe(1160);
  });

  it('a payment above the net payable (but below gross) is blocked; up to the net is allowed', async () => {
    // gross 1180, TDS 20 → net 1160. 1170 is below gross but above net.
    const inv = await approve(await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'inter', tdsSection: '194J', tdsRate: 2 }));
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    async function payApprove(amount: number) {
      let p = ((await (await createPayment(inv.id, amount)).json()) as { data: { id: string; version: number } }).data;
      p = ((await (await h.call(`/billing/payments/${p.id}/submit`, { tok: eng, org: ACME, method: 'POST', body: {}, headers: { 'if-match': String(p.version) } })).json()) as { data: { id: string; version: number } }).data;
      return h.call(`/billing/payments/${p.id}/approve`, { tok: owner, org: ACME, method: 'POST', body: {}, headers: { 'if-match': String(p.version) } });
    }

    expect((await payApprove(1170)).status).toBe(400); // exceeds net 1160
    expect((await payApprove(1160)).status).toBe(201); // exact net settlement
    const det = await detail(inv.id);
    expect(Number(det.outstanding)).toBe(0);
  });

  it('editing a draft recomputes the stored GST split', async () => {
    const inv = await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'intra' });
    const res = await h.call(`/billing/invoices/${inv.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH',
      body: { amount: 2000, gstRate: 12, gstTreatment: 'inter' }, headers: { 'if-match': String(inv.version) },
    });
    expect(res.status).toBe(200);
    const edited = ((await res.json()) as { data: Invoice }).data;
    expect(Number(edited.igst)).toBe(240); // 12% of 2000
    expect(Number(edited.cgst)).toBe(0);
    expect(Number(edited.tax_amount)).toBe(240);
  });

  it('the tax-summary rollup moves by exactly the approved invoices’ contribution', async () => {
    const before = await summary();
    // Two approved invoices: one intra (GST split), one inter with TDS.
    await approve(await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'intra' }));
    await approve(await createInvoice({ amount: 1000, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 }));
    const after = await summary();

    const d2 = (a: string, b: string) => Number((Number(b) - Number(a)).toFixed(2));
    expect(d2(before.taxable, after.taxable)).toBe(2000);
    expect(d2(before.gstInput.cgst, after.gstInput.cgst)).toBe(90); // from the intra invoice
    expect(d2(before.gstInput.sgst, after.gstInput.sgst)).toBe(90);
    expect(d2(before.gstInput.igst, after.gstInput.igst)).toBe(180); // from the inter invoice
    expect(d2(before.gstInput.total, after.gstInput.total)).toBe(360);
    expect(d2(before.tdsTotal, after.tdsTotal)).toBe(20);
    expect(d2(before.gross, after.gross)).toBe(2360); // 2000 + 360 GST
    expect(d2(before.netPayable, after.netPayable)).toBe(2340); // gross − 20 TDS

    const sec = after.tdsBySection.find((s) => s.section === '194C');
    expect(sec).toBeDefined();
    expect(Number(sec!.amount)).toBeGreaterThanOrEqual(20);
  });

  it('a draft invoice is excluded from the tax-summary until approved', async () => {
    const before = await summary();
    await createInvoice({ amount: 5000, gstRate: 18, gstTreatment: 'inter' }); // left as draft
    const after = await summary();
    expect(Number(after.gross)).toBe(Number(before.gross)); // unchanged
  });
});
