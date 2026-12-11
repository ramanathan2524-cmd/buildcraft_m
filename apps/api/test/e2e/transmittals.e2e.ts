/**
 * HTTP e2e for transmittals (phase 3, document management). Against a real
 * database through the restricted runtime role:
 *   • an engineer drafts a transmittal, adds items (a real drawing plus an
 *     'other' line), and cannot issue it empty;
 *   • a typed item whose document is absent is rejected;
 *   • issue freezes it (items can no longer be added); the owner acknowledges;
 *   • optimistic concurrency (If-Match) and cross-tenant isolation.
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

interface Transmittal { id: string; number: string; status: string; issued_by: string | null; acknowledged_by: string | null; version: number }
interface Item { id: string; item_type: string; item_id: string | null }
interface Detail { transmittal: Transmittal; items: Item[] }

d('HTTP e2e — transmittals', () => {
  let h: E2EHarness;
  let drawingId: string;

  beforeAll(async () => {
    h = await createHarness();
    // A real drawing to reference as a typed item.
    const res = await h.call('/drawings', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { projectId: PROJECT, number: `TD-${Date.now()}`, title: 'Transmittal test drawing' } });
    drawingId = ((await res.json()) as { data: { id: string } }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  async function create(tok: string, body: Record<string, unknown> = {}): Promise<Transmittal> {
    return ((await (await h.call('/transmittals', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, subject: 'IFC drawings', toParty: 'Acme Contractors', ...body } })).json()) as { data: Transmittal }).data;
  }
  async function addItem(tok: string, id: string, body: Record<string, unknown>) {
    return h.call(`/transmittals/${id}/items`, { tok, org: ACME, method: 'POST', body });
  }
  async function issue(tok: string, id: string, version: number) {
    return h.call(`/transmittals/${id}/issue`, { tok, org: ACME, method: 'POST', headers: { 'if-match': String(version) } });
  }
  async function detail(tok: string, id: string): Promise<Detail> {
    return ((await (await h.call(`/transmittals/${id}`, { tok, org: ACME })).json()) as { data: Detail }).data;
  }

  it('drafts, adds items, issues (needs ≥1 item) and is acknowledged', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const t = await create(eng, { purpose: 'for_construction', method: 'portal' });
    expect(t.number).toMatch(/^TRN-\d{3}$/);

    // Empty issue is refused.
    expect((await issue(eng, t.id, t.version)).status).toBe(400);

    // A typed item with a missing document is refused.
    expect((await addItem(eng, t.id, { itemType: 'drawing', itemId: '00000000-0000-0000-0000-000000000000' })).status).toBe(400);

    expect((await addItem(eng, t.id, { itemType: 'drawing', itemId: drawingId, copies: 2 })).status).toBe(201);
    expect((await addItem(eng, t.id, { itemType: 'other', description: 'Method statement PDF' })).status).toBe(201);

    const beforeIssue = await detail(eng, t.id);
    expect(beforeIssue.items).toHaveLength(2);

    const res = await issue(eng, t.id, t.version);
    expect(res.status).toBe(201);
    const issued = ((await res.json()) as { data: Transmittal }).data;
    expect(issued.status).toBe('issued');
    expect(issued.issued_by).toBe(ENGINEER);

    // Issued transmittal is frozen — no more items.
    expect((await addItem(eng, t.id, { itemType: 'other', description: 'late add' })).status).toBe(400);

    // Owner acknowledges receipt.
    const ack = await h.call(`/transmittals/${t.id}/acknowledge`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(issued.version) } });
    expect(ack.status).toBe(201);
    expect(((await ack.json()) as { data: Transmittal }).data.status).toBe('acknowledged');
  });

  it('a stale If-Match on issue → 409', async () => {
    const eng = await h.token(ENGINEER);
    const t = await create(eng);
    await addItem(eng, t.id, { itemType: 'other', description: 'doc' });
    expect((await issue(eng, t.id, t.version)).status).toBe(201);
    expect((await issue(eng, t.id, t.version)).status).toBe(409); // stale version (and already issued)
  });

  it('document-control analytics rolls up the awaiting-acknowledgement queue', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    // Issue one (awaiting ack) and issue+acknowledge another.
    const awaiting = await create(eng, { purpose: 'for_approval' });
    await addItem(eng, awaiting.id, { itemType: 'other', description: 'doc' });
    expect((await issue(eng, awaiting.id, awaiting.version)).status).toBe(201);

    const acked = await create(eng, { purpose: 'for_approval' });
    await addItem(eng, acked.id, { itemType: 'other', description: 'doc' });
    const issued = ((await (await issue(eng, acked.id, acked.version)).json()) as { data: Transmittal }).data;
    await h.call(`/transmittals/${acked.id}/acknowledge`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(issued.version) } });

    interface Analytics {
      total: number;
      byStatus: { draft: number; issued: number; acknowledged: number };
      byPurpose: { purpose: string; count: number }[];
      awaitingAck: number; acknowledged: number; staleAwaitingAck: number; oldestAwaitingAckDays: number; ackRate: number | null;
    }
    const res = await h.call(`/transmittals/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.awaitingAck).toBeGreaterThanOrEqual(1);
    expect(a.acknowledged).toBeGreaterThanOrEqual(1);
    expect(a.ackRate).not.toBeNull();
    // Freshly issued this run → not stale yet.
    expect(a.staleAwaitingAck).toBe(0);

    // transmittal:read gates it — a client is refused.
    expect((await h.call(`/transmittals/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s transmittals [§15.17]', async () => {
    const eng = await h.token(ENGINEER);
    await create(eng);
    const res = await h.call(`/transmittals?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Transmittal[] }).data).toHaveLength(0);
  });
});
