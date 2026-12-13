/**
 * HTTP e2e for project handover packages (phase 7). Against a real database
 * through the restricted runtime role:
 *   • handover:manage gates assembly; the client (read + accept) cannot create;
 *   • items (incl. a validated asset reference) are added in draft, then frozen
 *     once issued; a package cannot be issued empty;
 *   • issue → accept is a maker-checker sign-off: the issuer cannot accept, the
 *     engineer (no handover:accept) cannot accept, the client accepts;
 *   • reject (with reason) → reopen to draft → re-issue → accept;
 *   • cross-tenant isolation — another org never sees this org's packages.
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
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Pkg { id: string; code: string; status: string; version: number; rejection_reason: string | null }
interface Item { id: string; item_type: string; ref_id: string | null }
interface Asset { id: string }

d('HTTP e2e — handover packages', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const createPkg = (tok: string, title = 'O&M Handover', org = ACME) =>
    h.call('/handover', { tok, org, method: 'POST', body: { projectId: PROJECT, title } });
  const getPkg = async (tok: string, id: string) =>
    (await (await h.call(`/handover/${id}`, { tok, org: ACME })).json()) as { data: { package: Pkg; items: Item[] } };
  const addItem = (tok: string, id: string, body: object) =>
    h.call(`/handover/${id}/items`, { tok, org: ACME, method: 'POST', body });
  const newAsset = async (tok: string) =>
    ((await h.call('/assets', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, name: 'Lift for handover', category: 'elevator' } }).then((r) => r.json())) as { data: Asset }).data;

  it('handover:manage gates creation (client refused)', async () => {
    expect((await createPkg(await h.token(CLIENT))).status).toBe(403);
    const ok = await createPkg(await h.token(OWNER));
    expect([200, 201]).toContain(ok.status);
    expect(((await ok.json()) as { data: Pkg }).data.code).toMatch(/^HO-\d{3}$/);
  });

  it('cannot issue an empty package; items are validated then frozen on issue', async () => {
    const owner = await h.token(OWNER);
    let pkg = ((await createPkg(owner).then((r) => r.json())) as { data: Pkg }).data;

    // Empty issue is refused.
    expect((await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } })).status).toBe(400);

    // A bad asset reference is rejected…
    expect((await addItem(owner, pkg.id, { itemType: 'asset', refId: '00000000-0000-0000-0000-0000000000ff', title: 'ghost' })).status).toBe(400);
    // …a real one is accepted, alongside a free-text note.
    const asset = await newAsset(owner);
    expect([200, 201]).toContain((await addItem(owner, pkg.id, { itemType: 'asset', refId: asset.id, title: 'Passenger lift' })).status);
    expect([200, 201]).toContain((await addItem(owner, pkg.id, { itemType: 'note', title: 'Keys handed to facilities' })).status);

    // Issue, then items are frozen.
    pkg = ((await getPkg(owner, pkg.id)).data.package);
    const issued = await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } });
    expect(issued.status).toBe(201);
    expect(((await issued.json()) as { data: Pkg }).data.status).toBe('issued');
    expect((await addItem(owner, pkg.id, { itemType: 'note', title: 'too late' })).status).toBe(400);
  });

  it('issue → accept is a maker-checker sign-off with a permission gate', async () => {
    const owner = await h.token(OWNER);
    const pkg0 = ((await createPkg(owner).then((r) => r.json())) as { data: Pkg }).data;
    await addItem(owner, pkg0.id, { itemType: 'note', title: 'Warranty folder' });
    let pkg = (await getPkg(owner, pkg0.id)).data.package;
    pkg = ((await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } }).then((r) => r.json())) as { data: Pkg }).data;

    // The owner issued it → cannot also accept (maker-checker).
    expect((await h.call(`/handover/${pkg.id}/accept`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } })).status).toBe(403);
    // The engineer lacks handover:accept.
    expect((await h.call(`/handover/${pkg.id}/accept`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } })).status).toBe(403);
    // The client accepts.
    const accepted = await h.call(`/handover/${pkg.id}/accept`, { tok: await h.token(CLIENT), org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } });
    expect(accepted.status).toBe(201);
    expect(((await accepted.json()) as { data: Pkg }).data.status).toBe('accepted');
  });

  it('reject (with reason) → reopen → re-issue → accept', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);
    const pkg0 = ((await createPkg(owner).then((r) => r.json())) as { data: Pkg }).data;
    await addItem(owner, pkg0.id, { itemType: 'note', title: 'Draft manual' });
    let pkg = (await getPkg(owner, pkg0.id)).data.package;
    pkg = ((await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } }).then((r) => r.json())) as { data: Pkg }).data;

    // Client rejects with a reason.
    const rejected = await h.call(`/handover/${pkg.id}/reject`, { tok: client, org: ACME, method: 'POST', body: { reason: 'Missing lift warranty' }, headers: { 'if-match': String(pkg.version) } });
    expect(rejected.status).toBe(201);
    pkg = ((await rejected.json()) as { data: Pkg }).data;
    expect(pkg.status).toBe('rejected');
    expect(pkg.rejection_reason).toBe('Missing lift warranty');

    // Owner reopens to draft (items editable again), adds, re-issues.
    pkg = ((await h.call(`/handover/${pkg.id}/reopen`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } }).then((r) => r.json())) as { data: Pkg }).data;
    expect(pkg.status).toBe('draft');
    expect([200, 201]).toContain((await addItem(owner, pkg.id, { itemType: 'note', title: 'Lift warranty added' })).status);
    pkg = (await getPkg(owner, pkg.id)).data.package;
    pkg = ((await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } }).then((r) => r.json())) as { data: Pkg }).data;
    const accepted = await h.call(`/handover/${pkg.id}/accept`, { tok: client, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } });
    expect(accepted.status).toBe(201);
  });

  it('closeout-readiness analytics rolls up the acceptance queue and rate', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);
    // Build one accepted package: create → add an item → issue → client accepts.
    let pkg = ((await (await createPkg(owner, 'Analytics handover')).json()) as { data: Pkg }).data;
    expect((await addItem(owner, pkg.id, { itemType: 'note', title: 'Manual' })).status).toBeLessThan(400);
    pkg = (await getPkg(owner, pkg.id)).data.package;
    pkg = ((await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } }).then((r) => r.json())) as { data: Pkg }).data;
    expect((await h.call(`/handover/${pkg.id}/accept`, { tok: client, org: ACME, method: 'POST', headers: { 'if-match': String(pkg.version) } })).status).toBe(201);
    // And leave one in draft (preparation).
    await createPkg(owner, 'Draft handover');

    interface Analytics {
      total: number;
      byStatus: { draft: number; issued: number; accepted: number; rejected: number };
      inPreparation: number; awaitingAcceptance: number; accepted: number; rejected: number; acceptanceRate: number | null;
    }
    const res = await h.call(`/handover/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.accepted).toBeGreaterThanOrEqual(1);
    expect(a.inPreparation).toBeGreaterThanOrEqual(1);
    expect(a.acceptanceRate).not.toBeNull();

    // handover:read gates it — a worker (no handover:read) is refused.
    expect((await h.call(`/handover/analytics?projectId=${PROJECT}`, { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
  });

  it('isolates tenants — another org never sees this org’s packages [§15.17]', async () => {
    await createPkg(await h.token(OWNER), 'Secret handover');
    const other = await h.call('/handover?projectId=' + PROJECT, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: Pkg[] }).data).toHaveLength(0);
  });
});
