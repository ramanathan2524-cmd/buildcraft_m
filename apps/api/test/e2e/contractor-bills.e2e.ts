/**
 * HTTP e2e for contractor (subcontractor) bills — payable-side progress billing
 * (phase 5, slice 10). Against a real database through the restricted runtime
 * role, it covers:
 *   • permission scoping (preparer with contractorbill:create; client blocked);
 *   • retention + input GST split + TDS, and net_payable = gross + GST −
 *     retention − TDS (with no GST/TDS it is gross − retention);
 *   • the maker-checker certify lifecycle (preparer cannot certify) and
 *     immutability of certified bills;
 *   • the cumulative cap against a linked subcontract's revised value, and that
 *     a bill with no contract link is uncapped;
 *   • optimistic concurrency and cross-tenant isolation.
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
interface Bill {
  id: string; number: string; status: string; gross_amount: string;
  retention_amount: string; net_amount: string; gst_treatment: string;
  cgst: string; sgst: string; igst: string; gst_amount: string;
  tds_amount: string; net_payable: string; created_by: string | null; certified_by: string | null; version: number;
}
interface BillDetail { bill: Bill; grossInclGst: string; contractRevisedValue: string | null; certifiedToDate: string | null; remainingToCertify: string | null }

d('HTTP e2e — contractor (subcontractor) bills', () => {
  let h: E2EHarness;
  let vendorId: string;

  beforeAll(async () => {
    h = await createHarness();
    const res = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: 'Subcontractor Co' } });
    vendorId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  async function activeContract(originalValue = 100000): Promise<Contract> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const c = ((await (await h.call('/contracts', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Subcontract', counterparty: 'Subcontractor Co', originalValue } })).json()) as { data: Contract }).data;
    return ((await (await h.call(`/contracts/${c.id}/activate`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(c.version) } })).json()) as { data: Contract }).data;
  }
  async function createBill(tok: string, body: Record<string, unknown>) {
    return h.call(`/contractor-bills/projects/${PROJECT}`, { tok, org: ACME, method: 'POST', body: { vendorId, description: 'Subcontract work', ...body } });
  }
  async function billAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/contractor-bills/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  }
  async function detail(id: string): Promise<BillDetail> {
    return ((await (await h.call(`/contractor-bills/${id}`, { tok: await h.token(ENGINEER), org: ACME })).json()) as { data: BillDetail }).data;
  }
  /** engineer prepares & submits, owner certifies — returns the certify response. */
  async function prepareSubmitCertify(gross: number, contractId?: string, retentionPct?: number): Promise<Response> {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, { grossAmount: gross, contractId, retentionPct })).json()) as { data: Bill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: Bill }).data;
    return billAction(owner, bill.id, 'certify', bill.version);
  }

  it('preparer with contractorbill:create raises a bill with retention+GST+TDS; client without read is blocked', async () => {
    // gross 100000, retention 10% = 10000, intra GST 18% = 18000 (9000+9000), TDS 2% = 2000.
    const res = await createBill(await h.token(ENGINEER), { grossAmount: 100000, retentionPct: 10, gstRate: 18, gstTreatment: 'intra', tdsSection: '194C', tdsRate: 2 });
    expect([200, 201]).toContain(res.status);
    const bill = ((await res.json()) as { data: Bill }).data;
    expect(bill.status).toBe('draft');
    expect(bill.number).toMatch(/^CB-\d{4}$/);
    expect(Number(bill.cgst)).toBe(9000);
    expect(Number(bill.sgst)).toBe(9000);
    expect(Number(bill.retention_amount)).toBe(10000);
    expect(Number(bill.tds_amount)).toBe(2000);
    expect(Number(bill.net_amount)).toBe(90000); // gross − retention
    expect(Number(bill.net_payable)).toBe(106000); // 100000 + 18000 − 10000 − 2000

    const client = await h.call(`/contractor-bills?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('detail shows gross-incl-GST and (no contract) null valuation context', async () => {
    const bill = ((await (await createBill(await h.token(ENGINEER), { grossAmount: 50000, gstRate: 18, gstTreatment: 'inter' })).json()) as { data: Bill }).data;
    const det = await detail(bill.id);
    expect(Number(det.grossInclGst)).toBe(59000); // 50000 + 9000
    expect(det.contractRevisedValue).toBeNull();
    expect(det.remainingToCertify).toBeNull();
  });

  it('lifecycle: engineer submits → owner certifies; engineer cannot certify; cannot certify a draft', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, { grossAmount: 20000 })).json()) as { data: Bill }).data;

    expect((await billAction(owner, bill.id, 'certify', bill.version)).status).toBe(400); // draft

    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: Bill }).data;
    expect(bill.status).toBe('submitted');

    expect((await billAction(eng, bill.id, 'certify', bill.version)).status).toBe(403); // no contractorbill:certify

    const cert = await billAction(owner, bill.id, 'certify', bill.version);
    expect(cert.status).toBe(201);
    const certified = ((await cert.json()) as { data: Bill }).data;
    expect(certified.status).toBe('certified');
    expect(certified.certified_by).toBe(OWNER);
  });

  it('certified bills are immutable (PATCH → 409)', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, { grossAmount: 5000 })).json()) as { data: Bill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: Bill }).data;
    bill = ((await (await billAction(owner, bill.id, 'certify', bill.version)).json()) as { data: Bill }).data;
    const edit = await h.call(`/contractor-bills/${bill.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { grossAmount: 1 }, headers: { 'if-match': String(bill.version) } });
    expect(edit.status).toBe(409);
  });

  it('a linked subcontract caps cumulative certified gross at its revised value', async () => {
    const c = await activeContract(100000);
    expect((await prepareSubmitCertify(60000, c.id)).status).toBe(201);
    expect((await prepareSubmitCertify(60000, c.id)).status).toBe(400); // 60k + 60k > 100k
    const ok = await prepareSubmitCertify(40000, c.id); // 60k + 40k = 100k
    expect(ok.status).toBe(201);
    const det = await detail(((await ok.json()) as { data: Bill }).data.id);
    expect(Number(det.contractRevisedValue)).toBe(100000);
    expect(Number(det.certifiedToDate)).toBe(100000);
    expect(Number(det.remainingToCertify)).toBe(0);
  });

  it('bills with no contract link are not capped', async () => {
    // Large gross, no contractId → certifies regardless of any contract value.
    expect((await prepareSubmitCertify(10_000_000)).status).toBe(201);
  });

  it('editing a draft recomputes the stored split and net payable', async () => {
    const bill = ((await (await createBill(await h.token(ENGINEER), { grossAmount: 100000, gstRate: 18, gstTreatment: 'intra' })).json()) as { data: Bill }).data;
    const res = await h.call(`/contractor-bills/${bill.id}`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'PATCH',
      body: { grossAmount: 200000, gstRate: 12, gstTreatment: 'inter', retentionPct: 5 }, headers: { 'if-match': String(bill.version) },
    });
    expect(res.status).toBe(200);
    const edited = ((await res.json()) as { data: Bill }).data;
    expect(Number(edited.igst)).toBe(24000); // 12% of 200000
    expect(Number(edited.cgst)).toBe(0);
    expect(Number(edited.retention_amount)).toBe(10000); // 5% of 200000
    expect(Number(edited.net_payable)).toBe(214000); // 200000 + 24000 − 10000 − 0
  });

  it('reject records a reason; stale If-Match → 409', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let bill = ((await (await createBill(eng, { grossAmount: 1000 })).json()) as { data: Bill }).data;
    bill = ((await (await billAction(eng, bill.id, 'submit', bill.version)).json()) as { data: Bill }).data;
    const rej = await billAction(owner, bill.id, 'reject', bill.version, { rejectReason: 'Quantities disputed' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Bill }).data.status).toBe('rejected');

    const b2 = ((await (await createBill(eng, { grossAmount: 1000 })).json()) as { data: Bill }).data;
    expect((await billAction(eng, b2.id, 'submit', b2.version)).status).toBe(201);
    expect((await billAction(eng, b2.id, 'submit', b2.version)).status).toBe(409); // stale
  });

  it('payable certification analytics rolls up the certified gross, payable and retention held', async () => {
    const owner = await h.token(OWNER);
    // Certify a subcontractor bill: gross 80000, retention 10% = 8000, no GST/TDS → net payable 72000.
    const cert = await prepareSubmitCertify(80000, undefined, 10);
    expect(cert.status).toBe(201);

    interface Analytics {
      total: number;
      byStatus: { draft: number; submitted: number; certified: number; rejected: number };
      certifiedGross: number; certifiedPayable: number; retentionHeld: number;
      submittedGross: number; draftGross: number;
    }
    const res = await h.call(`/contractor-bills/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byStatus.certified).toBeGreaterThanOrEqual(1);
    expect(a.certifiedGross).toBeGreaterThanOrEqual(80000);
    expect(a.certifiedPayable).toBeGreaterThan(0);
    expect(a.retentionHeld).toBeGreaterThan(0);

    // contractorbill:read gates it — a client is refused.
    expect((await h.call(`/contractor-bills/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s contractor bills [§15.17]', async () => {
    const res = await h.call(`/contractor-bills?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Bill[] }).data).toHaveLength(0);
  });
});
