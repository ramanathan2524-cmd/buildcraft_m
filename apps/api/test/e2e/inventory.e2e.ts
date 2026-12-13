/**
 * HTTP e2e for procurement execution + the transaction-based stock ledger:
 * PO (create/issue) → goods receipt (partial + full, over-receipt guard) →
 * inventory balances from the append-only ledger → consumption (with insufficient
 * -stock guard). Permission scoping + cross-tenant isolation.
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

interface Po { id: string; number: string; status: string; total: string; version: number }
interface PoItem { id: string; description: string; quantity: string; received_qty: string }
interface Balance { item_key: string; balance: string }

// unique item names per run so balances are deterministic across repeated DBs
const CEMENT = `Cement-${Date.now()}`;
const STEEL = `Steel-${Date.now()}`;

d('HTTP e2e — purchase orders, goods receipt, stock ledger', () => {
  let h: E2EHarness;
  let vendorId: string;
  beforeAll(async () => {
    h = await createHarness();
    const v = await h.call('/vendors', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { name: `Supplier-${Date.now()}` } });
    vendorId = ((await v.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createPo(tok: string) {
    return h.call('/purchase-orders', {
      tok, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId, items: [
        { description: CEMENT, quantity: 100, unit: 'bags', unitPrice: 350 },
        { description: STEEL, quantity: 50, unit: 'kg', unitPrice: 60 },
      ] },
    });
  }
  async function getItems(tok: string, poId: string): Promise<PoItem[]> {
    const res = await h.call(`/purchase-orders/${poId}`, { tok, org: ACME });
    return ((await res.json()) as { data: { items: PoItem[] } }).data.items;
  }
  async function balance(tok: string, item: string): Promise<number> {
    const res = await h.call(`/inventory?projectId=${PROJECT}`, { tok, org: ACME });
    const b = ((await res.json()) as { data: Balance[] }).data.find((x) => x.item_key === item);
    return b ? Number(b.balance) : 0;
  }

  it('permission gates: engineer cannot create PO; client cannot read', async () => {
    expect((await createPo(await h.token(ENGINEER))).status).toBe(403);
    const client = await h.call(`/purchase-orders?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('cannot receive against a draft PO (must be issued) → 400', async () => {
    const po = ((await (await createPo(await h.token(OWNER))).json()) as { data: Po }).data;
    const items = await getItems(await h.token(OWNER), po.id);
    const grn = await h.call(`/purchase-orders/${po.id}/receipts`, {
      tok: await h.token(ENGINEER), org: ACME, method: 'POST',
      body: { lines: [{ poItemId: items[0].id, quantityReceived: 10 }] },
    });
    expect(grn.status).toBe(400);
  });

  it('full cycle: create → issue → partial & full receipt → ledger balances → consume', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const po = ((await (await createPo(owner)).json()) as { data: Po }).data;
    expect(po.status).toBe('draft');
    expect(Number(po.total)).toBe(100 * 350 + 50 * 60);

    // engineer cannot issue (needs po:create)
    expect((await h.call(`/purchase-orders/${po.id}/issue`, { tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) } })).status).toBe(403);

    // owner issues
    const issued = await h.call(`/purchase-orders/${po.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) } });
    expect(issued.status).toBe(201);
    expect(((await issued.json()) as { data: Po }).data.status).toBe('issued');

    const items = await getItems(owner, po.id);
    const cementItem = items.find((i) => i.description === CEMENT)!;
    const steelItem = items.find((i) => i.description === STEEL)!;

    // partial receipt: 60 of 100 cement
    const g1 = await h.call(`/purchase-orders/${po.id}/receipts`, {
      tok: eng, org: ACME, method: 'POST', body: { lines: [{ poItemId: cementItem.id, quantityReceived: 60 }] },
    });
    expect(g1.status).toBe(201);
    expect(await balance(eng, CEMENT)).toBe(60);

    // over-receive guard: 50 more cement would exceed 100
    const over = await h.call(`/purchase-orders/${po.id}/receipts`, {
      tok: eng, org: ACME, method: 'POST', body: { lines: [{ poItemId: cementItem.id, quantityReceived: 50 }] },
    });
    expect(over.status).toBe(400);

    // receive remaining 40 cement + 50 steel → PO fully received
    const g2 = await h.call(`/purchase-orders/${po.id}/receipts`, {
      tok: eng, org: ACME, method: 'POST',
      body: { lines: [{ poItemId: cementItem.id, quantityReceived: 40 }, { poItemId: steelItem.id, quantityReceived: 50 }] },
    });
    expect(g2.status).toBe(201);
    expect(((await g2.json()) as { data: { poFullyReceived: boolean } }).data.poFullyReceived).toBe(true);
    expect(await balance(eng, CEMENT)).toBe(100);
    expect(await balance(eng, STEEL)).toBe(50);

    const poAfter = ((await (await h.call(`/purchase-orders/${po.id}`, { tok: owner, org: ACME })).json()) as { data: { po: Po } }).data.po;
    expect(poAfter.status).toBe('received');

    // consume 30 cement → balance 70
    const c = await h.call('/inventory/consume', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, itemKey: CEMENT, quantity: 30, unit: 'bags' } });
    expect(c.status).toBe(201);
    expect(await balance(eng, CEMENT)).toBe(70);

    // over-consume guard
    const bust = await h.call('/inventory/consume', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, itemKey: CEMENT, quantity: 1000 } });
    expect(bust.status).toBe(400);

    // ledger has the movements
    const led = await h.call(`/inventory/ledger?projectId=${PROJECT}&item=${encodeURIComponent(CEMENT)}`, { tok: eng, org: ACME });
    const rows = ((await led.json()) as { data: { direction: string }[] }).data;
    expect(rows.some((r) => r.direction === 'in')).toBe(true);
    expect(rows.some((r) => r.direction === 'out')).toBe(true);
  });

  it('PO analytics rolls up the status mix and committed / outstanding spend', async () => {
    const owner = await h.token(OWNER);
    // Create a PO (draft → pipeline) worth 100*350 + 50*60 = 38000, then issue it.
    const po = ((await (await createPo(owner)).json()) as { data: Po }).data;
    await h.call(`/purchase-orders/${po.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) } });

    interface VendorSpend { vendorId: string | null; vendorName: string | null; committed: number; poCount: number }
    interface Analytics {
      totalPos: number;
      byStatus: { draft: number; issued: number; received: number; cancelled: number };
      committedSpend: number; receivedValue: number; outstandingValue: number; draftValue: number;
      byVendor: VendorSpend[];
    }
    const res = await h.call(`/purchase-orders/analytics?projectId=${PROJECT}`, { tok: await h.token(ENGINEER), org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.totalPos).toBeGreaterThanOrEqual(1);
    expect(a.byStatus.issued).toBeGreaterThanOrEqual(1);
    expect(a.outstandingValue).toBeGreaterThanOrEqual(38000);
    expect(a.committedSpend).toBe(Math.round((a.outstandingValue + a.receivedValue) * 100) / 100);
    expect(a.byVendor.length).toBeGreaterThanOrEqual(1);

    // po:read gates it — a client is refused.
    expect((await h.call('/purchase-orders/analytics', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('stock-position analytics classifies balances and is gated', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    // A fresh item received into stock so there is a known in-stock balance.
    const ITEM = `Analytics-Item-${Date.now()}`;
    const po = ((await (await h.call('/purchase-orders', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, vendorId, items: [{ description: ITEM, quantity: 20, unit: 'nos', unitPrice: 10 }] },
    })).json()) as { data: Po }).data;
    await h.call(`/purchase-orders/${po.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(po.version) } });
    const item = (await getItems(owner, po.id)).find((i) => i.description === ITEM)!;
    await h.call(`/purchase-orders/${po.id}/receipts`, { tok: eng, org: ACME, method: 'POST', body: { lines: [{ poItemId: item.id, quantityReceived: 20 }] } });

    interface Analytics {
      totalItems: number; inStock: number; depleted: number; negative: number;
      negativeItems: { item_key: string; unit: string; balance: number }[];
    }
    const res = await h.call(`/inventory/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.totalItems).toBeGreaterThanOrEqual(1);
    expect(a.inStock).toBeGreaterThanOrEqual(1); // our fresh item
    expect(a.negative).toBe(0); // the consume guard prevents negative stock via the API
    expect(Array.isArray(a.negativeItems)).toBe(true);

    // inventory:read gates it — a client is refused.
    expect((await h.call(`/inventory/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s purchase orders [§15.17]', async () => {
    const res = await h.call(`/purchase-orders?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Po[] }).data).toHaveLength(0);
  });
});
