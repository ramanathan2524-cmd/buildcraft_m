/**
 * HTTP e2e for invoice reconciliation (phase 4) — the three-way match. Against a
 * real database through the restricted runtime role:
 *   • a PO is created, issued and goods received; a vendor invoice cites the PO;
 *   • the reconciliation view derives ordered / received / invoiced live and
 *     classifies the match (matched / over_received / over_ordered);
 *   • recording a decision needs invoice:reconcile (the engineer lacks it);
 *   • the invoice creator may not reconcile their own invoice (maker-checker);
 *   • a dispute needs a note; an invoice with no PO link cannot be reconciled;
 *   • cross-tenant isolation.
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

interface Po { id: string; version: number }
interface PoItem { id: string; description: string }
interface Invoice { id: string; version: number }
interface Computed { ordered_amount: string; received_amount: string; invoiced_amount: string; received_variance: string; result: string }
interface View { computed: Computed; reconciliation: { decision: string; result: string; note: string | null } | null }

d('HTTP e2e — invoice reconciliation (three-way match)', () => {
  let h: E2EHarness;
  let vendorId: string;

  beforeAll(async () => {
    h = await createHarness();
    // Enrol the Owner on the seeded project (the seed leaves them off it as a
    // non-member control); project-scoped writes require membership.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
    const v = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: `Recon Vendor ${Date.now()}` } });
    vendorId = ((await v.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  // Build an issued PO (cement 100×350 + steel 50×60 = ordered 38000) and return its items.
  async function issuedPo(): Promise<{ po: Po; cement: PoItem; steel: PoItem }> {
    const owner = await h.token(OWNER);
    const po = ((await (await h.call('/purchase-orders', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId, items: [
        { description: `Cement ${Date.now()}-${Math.random()}`, quantity: 100, unit: 'bags', unitPrice: 350 },
        { description: `Steel ${Date.now()}-${Math.random()}`, quantity: 50, unit: 'kg', unitPrice: 60 },
      ] },
    })).json()) as { data: Po }).data;
    const items = ((await (await h.call(`/purchase-orders/${po.id}`, { tok: owner, org: ACME })).json()) as { data: { items: PoItem[] } }).data.items;
    const issued = ((await (await h.call(`/purchase-orders/${po.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) } })).json()) as { data: Po }).data;
    const cement = items.find((i) => i.description.startsWith('Cement'))!;
    const steel = items.find((i) => i.description.startsWith('Steel'))!;
    return { po: issued, cement, steel };
  }

  async function receive(poId: string, lines: { poItemId: string; quantityReceived: number }[]) {
    return h.call(`/purchase-orders/${poId}/receipts`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { lines } });
  }
  async function createInvoice(tok: string, poId: string, amount: number): Promise<Invoice> {
    return ((await (await h.call('/billing/invoices', {
      tok, org: ACME, method: 'POST', body: { projectId: PROJECT, vendorId, poId, description: 'Supply', amount },
    })).json()) as { data: Invoice }).data;
  }
  async function view(tok: string, invoiceId: string): Promise<View> {
    return ((await (await h.call(`/reconciliation/invoices/${invoiceId}`, { tok, org: ACME })).json()) as { data: View }).data;
  }
  function reconcile(tok: string, invoiceId: string, body: object) {
    return h.call(`/reconciliation/invoices/${invoiceId}`, { tok, org: ACME, method: 'POST', body });
  }

  it('matches an invoice that equals the goods received', async () => {
    const { po, cement, steel } = await issuedPo();
    await receive(po.id, [{ poItemId: cement.id, quantityReceived: 100 }, { poItemId: steel.id, quantityReceived: 50 }]); // received 38000
    const inv = await createInvoice(await h.token(ENGINEER), po.id, 38000);

    const v = await view(await h.token(ENGINEER), inv.id);
    expect(v.computed.ordered_amount).toBe('38000.0000');
    expect(v.computed.received_amount).toBe('38000.0000');
    expect(v.computed.result).toBe('matched');
    expect(v.reconciliation).toBeNull();

    // Owner records the decision (invoice:reconcile); engineer is refused.
    expect((await reconcile(await h.token(ENGINEER), inv.id, { decision: 'accepted' })).status).toBe(403);
    const acc = await reconcile(await h.token(OWNER), inv.id, { decision: 'accepted' });
    expect(acc.status).toBe(201);
    const after = await view(await h.token(OWNER), inv.id);
    expect(after.reconciliation?.decision).toBe('accepted');
    expect(after.reconciliation?.result).toBe('matched');
  });

  it('flags an invoice billed beyond goods received, and disputing needs a note', async () => {
    const { po, cement } = await issuedPo();
    await receive(po.id, [{ poItemId: cement.id, quantityReceived: 100 }]); // received 35000 only
    const inv = await createInvoice(await h.token(ENGINEER), po.id, 38000); // billed 38000

    const v = await view(await h.token(OWNER), inv.id);
    expect(v.computed.received_amount).toBe('35000.0000');
    expect(v.computed.result).toBe('over_received');
    expect(v.computed.received_variance).toBe('3000.0000');

    // Dispute without a note is rejected; with a note it sticks.
    expect((await reconcile(await h.token(OWNER), inv.id, { decision: 'disputed' })).status).toBe(400);
    const disp = await reconcile(await h.token(OWNER), inv.id, { decision: 'disputed', note: 'Short-received 50kg steel' });
    expect(disp.status).toBe(201);
    expect((await view(await h.token(OWNER), inv.id)).reconciliation?.decision).toBe('disputed');
  });

  it('flags billing beyond the PO as over_ordered', async () => {
    const { po, cement, steel } = await issuedPo();
    await receive(po.id, [{ poItemId: cement.id, quantityReceived: 100 }, { poItemId: steel.id, quantityReceived: 50 }]);
    const inv = await createInvoice(await h.token(ENGINEER), po.id, 40000); // > ordered 38000
    expect((await view(await h.token(OWNER), inv.id)).computed.result).toBe('over_ordered');
  });

  it('forbids the invoice creator from reconciling it (maker-checker)', async () => {
    const { po, cement, steel } = await issuedPo();
    await receive(po.id, [{ poItemId: cement.id, quantityReceived: 100 }, { poItemId: steel.id, quantityReceived: 50 }]);
    // Owner both creates and tries to reconcile → blocked by maker-checker (owner has both perms).
    const inv = await createInvoice(await h.token(OWNER), po.id, 38000);
    expect((await reconcile(await h.token(OWNER), inv.id, { decision: 'accepted' })).status).toBe(403);
  });

  it('three-way-match analytics rolls up exceptions, disputes and over-billing exposure', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    // A clean match (accepted).
    const m = await issuedPo();
    await receive(m.po.id, [{ poItemId: m.cement.id, quantityReceived: 100 }, { poItemId: m.steel.id, quantityReceived: 50 }]);
    const matchedInv = await createInvoice(eng, m.po.id, 38000);
    expect((await reconcile(owner, matchedInv.id, { decision: 'accepted' })).status).toBe(201);
    // An over_ordered exception, disputed (billed 40000 vs ordered 38000 → +2000 exposure).
    const o = await issuedPo();
    await receive(o.po.id, [{ poItemId: o.cement.id, quantityReceived: 100 }, { poItemId: o.steel.id, quantityReceived: 50 }]);
    const overInv = await createInvoice(eng, o.po.id, 40000);
    expect((await reconcile(owner, overInv.id, { decision: 'disputed', note: 'Billed beyond PO' })).status).toBe(201);

    interface Analytics {
      total: number;
      byResult: { matched: number; over_ordered: number; over_received: number; under_billed: number };
      byDecision: { pending: number; accepted: number; disputed: number };
      exceptions: number; disputed: number; overBilledExposure: number;
    }
    const res = await h.call(`/reconciliation/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byResult.matched).toBeGreaterThanOrEqual(1);
    expect(a.byResult.over_ordered).toBeGreaterThanOrEqual(1);
    expect(a.exceptions).toBeGreaterThanOrEqual(1);
    expect(a.disputed).toBeGreaterThanOrEqual(1);
    expect(a.overBilledExposure).toBeGreaterThanOrEqual(2000);

    // invoice:read gates it — a client is refused.
    expect((await h.call(`/reconciliation/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('cannot reconcile an invoice with no PO link, and isolates tenants [§15.17]', async () => {
    const noPo = ((await (await h.call('/billing/invoices', {
      tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { projectId: PROJECT, vendorId, description: 'No PO', amount: 500 },
    })).json()) as { data: Invoice }).data;
    expect((await h.call(`/reconciliation/invoices/${noPo.id}`, { tok: await h.token(OWNER), org: ACME })).status).toBe(400);

    const other = await h.call(`/reconciliation?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: unknown[] }).data).toHaveLength(0);
  });
});
