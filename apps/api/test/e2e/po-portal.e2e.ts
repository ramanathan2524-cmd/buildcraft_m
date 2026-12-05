/**
 * HTTP e2e for the vendor portal — tokenized PO share links (phase 7). Against
 * a real database through the restricted runtime role:
 *   • po:create gates mint & revoke (a SiteEngineer with po:read but not
 *     po:create is refused); only an ISSUED PO can be shared (draft → 400);
 *   • the PUBLIC view needs NO session/org — a valid token returns a safe,
 *     whitelisted projection (number, items + amounts, vendor name, branding)
 *     and leaks no internal id/org/token field;
 *   • a vendor can acknowledge ONCE (second time → 400); the token survives the
 *     acknowledgement so the vendor can keep tracking delivery;
 *   • revoking makes the link stop resolving (404); an invalid token is 404.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Vendor { id: string }
interface Po { id: string; number: string; status: string; version: number }

d('HTTP e2e — vendor portal (PO share links)', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('mints on an issued PO, serves a safe public view, acknowledges once, revokes', async () => {
    const owner = await h.token(OWNER);

    const vendor = await json<Vendor>(await h.call('/vendors', {
      tok: owner, org: ACME, method: 'POST', body: { name: `Supplier ${Date.now()}` },
    }));
    const po = await json<Po>(await h.call('/purchase-orders', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId: vendor.id, items: [{ description: 'Cement', quantity: 100, unit: 'bag', unitPrice: 12.5 }] },
    }));
    expect(po.status).toBe('draft');

    // A draft PO cannot be shared yet.
    expect((await h.call(`/purchase-orders/${po.id}/share`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);

    // An engineer (po:read but not po:create) cannot mint.
    expect((await h.call(`/purchase-orders/${po.id}/share`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);

    // Issue, then share.
    const issued = await json<Po>(await h.call(`/purchase-orders/${po.id}/issue`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) },
    }));
    expect(issued.status).toBe('issued');
    const { token } = await json<{ token: string }>(await h.call(`/purchase-orders/${po.id}/share`, { tok: owner, org: ACME, method: 'POST' }));
    expect(typeof token).toBe('string');

    // Public view — no session, no org header.
    const view = (await (await h.call(`/public/purchase-orders/${token}`)).json()).data as Record<string, unknown>;
    expect(view.number).toBe(issued.number);
    expect(view.status).toBe('issued');
    const items = view.items as { description: string; amount: number; receivedQty: number }[];
    expect(items[0].description).toBe('Cement');
    expect(items[0].amount).toBe(1250); // 100 × 12.5, derived
    expect((view.branding as { brandColor: string }).brandColor).toMatch(/^#[0-9a-f]{6}$/);
    for (const leaky of ['id', 'org_id', 'project_id', 'created_by', 'share_token_hash', 'version']) {
      expect(view[leaky]).toBeUndefined();
    }

    // Vendor acknowledges once.
    const acked = (await (await h.call(`/public/purchase-orders/${token}/acknowledge`, {
      method: 'POST', body: { name: 'Sam Vendor', note: 'Shipping Monday' },
    })).json()).data as Record<string, unknown>;
    expect(acked.acknowledgedByName).toBe('Sam Vendor');
    expect(acked.acknowledgedAt).not.toBeNull();
    // A second acknowledgement is refused, but the link still resolves for viewing.
    expect((await h.call(`/public/purchase-orders/${token}/acknowledge`, { method: 'POST', body: { name: 'Sam Vendor' } })).status).toBe(400);
    expect((await h.call(`/public/purchase-orders/${token}`)).status).toBe(200);

    // Revoke stops the link resolving.
    expect((await h.call(`/purchase-orders/${po.id}/share`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await h.call(`/public/purchase-orders/${token}`)).status).toBe(404);
  });

  it('serves a vendor-wide portal listing all the vendor issued POs', async () => {
    const owner = await h.token(OWNER);
    const vendor = await json<Vendor>(await h.call('/vendors', {
      tok: owner, org: ACME, method: 'POST', body: { name: `Portal Supplier ${Date.now()}` },
    }));
    // One issued PO and one left as draft — only the issued one should appear.
    const mk = async (desc: string) => json<Po>(await h.call('/purchase-orders', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId: vendor.id, items: [{ description: desc, quantity: 1, unit: 'nos', unitPrice: 10 }] },
    }));
    const a = await mk('Visible order');
    const draft = await mk('Hidden draft');
    await h.call(`/purchase-orders/${a.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(a.version) } });

    // A second vendor with its own issued PO — the first vendor's link must never reach it.
    const other = await json<Vendor>(await h.call('/vendors', {
      tok: owner, org: ACME, method: 'POST', body: { name: `Other Supplier ${Date.now()}` },
    }));
    const otherPo = await json<Po>(await h.call('/purchase-orders', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId: other.id, items: [{ description: 'Not yours', quantity: 1, unit: 'nos', unitPrice: 10 }] },
    }));
    await h.call(`/purchase-orders/${otherPo.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(otherPo.version) } });

    // vendor:manage gates the portal link — an engineer cannot mint it.
    expect((await h.call(`/vendors/${vendor.id}/share`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);

    const { token } = await json<{ token: string }>(await h.call(`/vendors/${vendor.id}/share`, { tok: owner, org: ACME, method: 'POST' }));
    const view = (await (await h.call(`/public/vendors/${token}`)).json()).data as {
      vendorName: string; purchaseOrders: { number: string; status: string }[]; branding: { brandColor: string };
    };
    expect(view.vendorName).toContain('Portal Supplier');
    expect(view.purchaseOrders).toHaveLength(1); // only the issued PO, not the draft
    expect(view.purchaseOrders[0].number).toBe(a.number);
    expect(view.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);

    // Drill into the issued PO from the vendor link → the full order with line items.
    const poView = (await (await h.call(`/public/vendors/${token}/purchase-orders/${a.id}`)).json()).data as {
      number: string; items: { description: string; amount: number }[]; branding: { brandColor: string };
    };
    expect(poView.number).toBe(a.number);
    expect(poView.items).toHaveLength(1);
    expect(poView.items[0].description).toBe('Visible order');
    expect(poView.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);
    // The same link cannot drill into the vendor's own DRAFT PO, nor another vendor's PO.
    expect((await h.call(`/public/vendors/${token}/purchase-orders/${draft.id}`)).status).toBe(404);
    expect((await h.call(`/public/vendors/${token}/purchase-orders/${otherPo.id}`)).status).toBe(404);

    // Revoke stops the portal resolving — the list and the drill-down both 404.
    expect((await h.call(`/vendors/${vendor.id}/share`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await h.call(`/public/vendors/${token}`)).status).toBe(404);
    expect((await h.call(`/public/vendors/${token}/purchase-orders/${a.id}`)).status).toBe(404);
  });

  it('404s an invalid token', async () => {
    expect((await h.call('/public/purchase-orders/not-a-real-token')).status).toBe(404);
    expect((await h.call('/public/vendors/not-a-real-token')).status).toBe(404);
    expect((await h.call('/public/vendors/not-a-real-token/purchase-orders/00000000-0000-0000-0000-000000000000')).status).toBe(404);
  });
});
