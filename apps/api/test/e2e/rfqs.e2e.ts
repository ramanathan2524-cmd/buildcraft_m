/**
 * HTTP e2e for RFQs & vendor comparison (phase 4). Against a real database
 * through the restricted runtime role:
 *   • create an RFQ (auto RFQ-NNN) with line items and invited vendors;
 *   • send (needs ≥1 item AND ≥1 vendor); items/vendors frozen after draft;
 *   • record a quotation per invited vendor with a unit price per line, the
 *     amount (qty × unit price) and total computed server-side;
 *   • a non-invited vendor is refused; a second quote from the same vendor 409s;
 *   • the comparison returns quotes cheapest-first; award sets awarded_quote_id
 *     under the `rfq_award_iff_awarded` invariant; the awarded quote can't be
 *     withdrawn;
 *   • rfq:manage vs rfq:quote permission split; cross-tenant isolation.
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

interface Rfq { id: string; number: string; status: string; version: number; awarded_quote_id: string | null }
interface RfqItem { id: string; description: string; quantity: string }
interface Quotation { id: string; vendor_id: string; vendor_name: string; status: string; total: string }
interface Detail { rfq: Rfq; items: RfqItem[]; vendors: { vendor_id: string; status: string }[]; quotations: Quotation[]; lines: { quotation_id: string; rfq_item_id: string; amount: string }[] }

d('HTTP e2e — RFQs & vendor comparison', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
    // The Owner holds rfq:manage but the seed does not enrol them on the seeded
    // project; project-scoped writes require membership, so enrol them first.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterAll(async () => { await h?.close(); });

  const mkVendor = async (tok: string, name: string): Promise<string> =>
    ((await (await h.call('/vendors', { tok, org: ACME, method: 'POST', body: { name } })).json()) as { data: { id: string } }).data.id;
  const detail = async (tok: string, id: string): Promise<Detail> =>
    ((await (await h.call(`/rfqs/${id}`, { tok, org: ACME })).json()) as { data: Detail }).data;

  it('runs a full RFQ: create → send → quotes → compare → award', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const v1 = await mkVendor(owner, `Vendor One ${Date.now()}`);
    const v2 = await mkVendor(owner, `Vendor Two ${Date.now()}`);

    // Create with two items + both vendors invited.
    const createRes = await h.call('/rfqs', {
      tok: owner, org: ACME, method: 'POST',
      body: {
        projectId: PROJECT,
        title: 'Cement & steel RFQ',
        items: [
          { description: 'OPC 53 cement', quantity: 100, unit: 'bags' },
          { description: 'TMT 12mm', quantity: 5, unit: 'tonne' },
        ],
        vendorIds: [v1, v2],
      },
    });
    expect([200, 201]).toContain(createRes.status);
    let rfq = ((await createRes.json()) as { data: Rfq }).data;
    expect(rfq.number).toMatch(/^RFQ-\d{3}$/);
    expect(rfq.status).toBe('draft');

    // Engineer (rfq:read) can view the draft.
    const d0 = await detail(eng, rfq.id);
    expect(d0.items).toHaveLength(2);
    expect(d0.vendors).toHaveLength(2);

    // Engineer cannot send (needs rfq:manage); owner sends.
    expect((await h.call(`/rfqs/${rfq.id}/send`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(rfq.version) } })).status).toBe(403);
    const sent = await h.call(`/rfqs/${rfq.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(rfq.version) } });
    expect(sent.status).toBe(201);
    rfq = ((await sent.json()) as { data: Rfq }).data;
    expect(rfq.status).toBe('sent');

    // Items are frozen once sent.
    expect((await h.call(`/rfqs/${rfq.id}/items`, { tok: owner, org: ACME, method: 'POST', body: { description: 'late add', quantity: 1 } })).status).toBe(400);

    const items = (await detail(eng, rfq.id)).items;
    const cement = items.find((i) => i.description.startsWith('OPC'))!;
    const steel = items.find((i) => i.description.startsWith('TMT'))!;

    // Engineer (rfq:quote) records both vendors' quotations.
    const quote = (vendorId: string, cementPrice: number, steelPrice: number) =>
      h.call(`/rfqs/${rfq.id}/quotations`, {
        tok: eng, org: ACME, method: 'POST',
        body: { vendorId, lines: [{ rfqItemId: cement.id, unitPrice: cementPrice }, { rfqItemId: steel.id, unitPrice: steelPrice }] },
      });
    const q1Res = await quote(v1, 5, 60000); // 100*5 + 5*60000 = 500 + 300000 = 300500
    expect(q1Res.status).toBe(201);
    expect(Number(((await q1Res.json()) as { data: Quotation }).data.total)).toBe(300500);
    expect((await quote(v2, 4.5, 61000)).status).toBe(201); // 450 + 305000 = 305450

    // A second quote from the same vendor conflicts.
    expect((await quote(v1, 1, 1)).status).toBe(409);

    // Comparison: cheapest first (v1 = 300500 < v2 = 305450).
    const cmp = await detail(owner, rfq.id);
    expect(cmp.quotations.map((q) => Number(q.total))).toEqual([300500, 305450]);
    expect(cmp.vendors.every((v) => v.status === 'quoted')).toBe(true);
    expect(cmp.lines).toHaveLength(4); // 2 items × 2 quotes

    // Award the cheaper quote.
    const winner = cmp.quotations[0];
    const awarded = await h.call(`/rfqs/${rfq.id}/award`, {
      tok: owner, org: ACME, method: 'POST', body: { quotationId: winner.id }, headers: { 'if-match': String(rfq.version) },
    });
    expect(awarded.status).toBe(201);
    rfq = ((await awarded.json()) as { data: Rfq }).data;
    expect(rfq.status).toBe('awarded');
    expect(rfq.awarded_quote_id).toBe(winner.id);

    // The awarded quote cannot be withdrawn.
    expect((await h.call(`/rfqs/quotations/${winner.id}/withdraw`, { tok: eng, org: ACME, method: 'POST' })).status).toBe(400);
  });

  it('refuses to send without a vendor, and a non-invited vendor cannot quote', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const outsider = await mkVendor(owner, `Outsider ${Date.now()}`);
    // No vendors invited.
    const res = await h.call('/rfqs', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title: 'No-vendor RFQ', items: [{ description: 'Sand', quantity: 10 }] },
    });
    const rfq = ((await res.json()) as { data: Rfq }).data;
    expect((await h.call(`/rfqs/${rfq.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(rfq.version) } })).status).toBe(400);

    // Invite one vendor and send, then an un-invited vendor is refused.
    const v = await mkVendor(owner, `Invited ${Date.now()}`);
    await h.call(`/rfqs/${rfq.id}/vendors`, { tok: owner, org: ACME, method: 'POST', body: { vendorId: v } });
    const sent = await h.call(`/rfqs/${rfq.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(rfq.version) } });
    const sentRfq = ((await sent.json()) as { data: Rfq }).data;
    const sand = (await detail(owner, sentRfq.id)).items[0];
    const bad = await h.call(`/rfqs/${sentRfq.id}/quotations`, {
      tok: eng, org: ACME, method: 'POST', body: { vendorId: outsider, lines: [{ rfqItemId: sand.id, unitPrice: 2 }] },
    });
    expect(bad.status).toBe(400);
  });

  it('sourcing analytics rolls up the open/awarded queue and the vendor response rate', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const v1 = await mkVendor(owner, `Analytics Vendor A ${Date.now()}`);
    const v2 = await mkVendor(owner, `Analytics Vendor B ${Date.now()}`);

    // An awarded RFQ: 2 vendors invited, both quote, cheaper awarded.
    const cr = await h.call('/rfqs', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title: 'Analytics RFQ', items: [{ description: 'Pipe', quantity: 10, unit: 'm' }], vendorIds: [v1, v2] },
    });
    let rfq = ((await cr.json()) as { data: Rfq }).data;
    rfq = ((await (await h.call(`/rfqs/${rfq.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(rfq.version) } })).json()) as { data: Rfq }).data;
    const item = (await detail(eng, rfq.id)).items[0];
    await h.call(`/rfqs/${rfq.id}/quotations`, { tok: eng, org: ACME, method: 'POST', body: { vendorId: v1, lines: [{ rfqItemId: item.id, unitPrice: 100 }] } }); // 1000
    await h.call(`/rfqs/${rfq.id}/quotations`, { tok: eng, org: ACME, method: 'POST', body: { vendorId: v2, lines: [{ rfqItemId: item.id, unitPrice: 120 }] } }); // 1200
    const winner = (await detail(owner, rfq.id)).quotations[0];
    await h.call(`/rfqs/${rfq.id}/award`, { tok: owner, org: ACME, method: 'POST', body: { quotationId: winner.id }, headers: { 'if-match': String(rfq.version) } });

    interface Analytics {
      total: number;
      byStatus: { draft: number; sent: number; awarded: number; cancelled: number };
      open: number; overdue: number; awardedValue: number;
      invitedTotal: number; quotedTotal: number; responseRate: number | null;
    }
    const res = await h.call(`/rfqs/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byStatus.awarded).toBeGreaterThanOrEqual(1);
    expect(a.awardedValue).toBeGreaterThanOrEqual(1000); // the cheaper quote won
    expect(a.invitedTotal).toBeGreaterThanOrEqual(2);
    expect(a.quotedTotal).toBeGreaterThanOrEqual(2);
    expect(a.responseRate).not.toBeNull();

    // rfq:read gates it — a client is refused.
    expect((await h.call(`/rfqs/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('enforces the permission split and cross-tenant isolation [§15.17]', async () => {
    const owner = await h.token(OWNER);
    await h.call('/rfqs', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title: 'Private RFQ', items: [{ description: 'X', quantity: 1 }] },
    });
    // Engineer lacks rfq:manage.
    expect((await h.call('/rfqs', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Nope', items: [{ description: 'Y', quantity: 1 }] } })).status).toBe(403);
    // Client lacks rfq:read.
    expect((await h.call(`/rfqs?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
    // Another tenant sees none of this project's RFQs.
    const other = await h.call(`/rfqs?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: Rfq[] }).data).toHaveLength(0);
  });
});
