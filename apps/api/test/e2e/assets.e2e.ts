/**
 * HTTP e2e for the asset & warranty register (phase 7). Against a real database
 * through the restricted runtime role:
 *   • asset:manage gates registration; the engineer (read + defect) and client
 *     (read only) are refused where they lack a permission;
 *   • a registered asset reports live coverage (within warranty now / past DLP);
 *   • a defect captures coverage at report time, then walks open → acknowledged
 *     → resolved → closed;
 *   • maker-checker: whoever resolved a defect cannot also close it;
 *   • an asset with an open defect cannot be decommissioned; once closed it can;
 *   • cross-tenant isolation — another org never sees this org's assets.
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

const dateIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

interface Asset { id: string; tag: string; status: string; version: number }
interface Defect { id: string; status: string; within_warranty: boolean; within_dlp: boolean; version: number }
interface Coverage { within_warranty_now: boolean; within_dlp_now: boolean; warranty_days_left: number | null; dlp_days_left: number | null }

d('HTTP e2e — asset & warranty register', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const createAsset = (tok: string, body: object, org = ACME) =>
    h.call('/assets', { tok, org, method: 'POST', body });
  const getAsset = async (tok: string, id: string) =>
    (await (await h.call(`/assets/${id}`, { tok, org: ACME })).json()) as { data: { asset: Asset; coverage: Coverage; defects: Defect[] } };

  // A chiller still under warranty but past its defect-liability period.
  const chillerBody = {
    projectId: PROJECT,
    name: 'Chiller Unit 1',
    category: 'hvac',
    commissionedAt: dateIn(-400),
    warrantyStart: dateIn(-400),
    warrantyEnd: dateIn(60),
    defectLiabilityUntil: dateIn(-30),
  };

  it('asset:manage gates registration (engineer & client refused)', async () => {
    expect((await createAsset(await h.token(ENGINEER), chillerBody)).status).toBe(403);
    expect((await createAsset(await h.token(CLIENT), chillerBody)).status).toBe(403);
    const ok = await createAsset(await h.token(OWNER), chillerBody);
    expect([200, 201]).toContain(ok.status);
    const asset = ((await ok.json()) as { data: Asset }).data;
    expect(asset.tag).toMatch(/^ASSET-\d{3}$/);
    expect(asset.status).toBe('active');
  });

  it('rejects an invalid warranty window (end before start) with 400', async () => {
    const res = await createAsset(await h.token(OWNER), {
      projectId: PROJECT, name: 'Bad dates', warrantyStart: dateIn(10), warrantyEnd: dateIn(-10),
    });
    expect(res.status).toBe(400);
  });

  it('reports live coverage and walks a defect through its lifecycle with maker-checker', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    const asset = ((await createAsset(owner, { ...chillerBody, name: 'Lift A' }).then((r) => r.json())) as { data: Asset }).data;

    // Live coverage: within warranty, past DLP.
    const view = await getAsset(owner, asset.id);
    expect(view.data.coverage.within_warranty_now).toBe(true);
    expect(view.data.coverage.within_dlp_now).toBe(false);
    expect(view.data.coverage.warranty_days_left).toBeGreaterThan(0);

    // The engineer (asset:defect) raises a defect; coverage is captured now.
    const raised = await h.call(`/assets/${asset.id}/defects`, {
      tok: engineer, org: ACME, method: 'POST', body: { title: 'Compressor noise', severity: 'high' },
    });
    expect([200, 201]).toContain(raised.status);
    let defect = ((await raised.json()) as { data: Defect }).data;
    expect(defect.status).toBe('open');
    expect(defect.within_warranty).toBe(true); // captured at report time
    expect(defect.within_dlp).toBe(false);

    // The client (read only) cannot raise a defect.
    expect((await h.call(`/assets/${asset.id}/defects`, { tok: await h.token(CLIENT), org: ACME, method: 'POST', body: { title: 'x' } })).status).toBe(403);

    // acknowledge → resolve (by the engineer).
    const ack = await h.call(`/assets/defects/${defect.id}/acknowledge`, { tok: engineer, org: ACME, method: 'POST', headers: { 'if-match': String(defect.version) } });
    defect = ((await ack.json()) as { data: Defect }).data;
    expect(defect.status).toBe('acknowledged');

    const resolved = await h.call(`/assets/defects/${defect.id}/resolve`, {
      tok: engineer, org: ACME, method: 'POST', body: { resolution: 'Replaced compressor mount' }, headers: { 'if-match': String(defect.version) },
    });
    defect = ((await resolved.json()) as { data: Defect }).data;
    expect(defect.status).toBe('resolved');

    // The engineer lacks asset:verify → cannot close.
    expect((await h.call(`/assets/defects/${defect.id}/close`, { tok: engineer, org: ACME, method: 'POST', headers: { 'if-match': String(defect.version) } })).status).toBe(403);

    // The owner (asset:verify) closes it — a different person from the resolver.
    const closed = await h.call(`/assets/defects/${defect.id}/close`,{ tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(defect.version) } });
    expect(closed.status).toBe(201); // POST action — the API returns 201 by convention
    expect(((await closed.json()) as { data: Defect }).data.status).toBe('closed');
  });

  it('maker-checker: the resolver cannot close their own defect (403)', async () => {
    const owner = await h.token(OWNER);
    const asset = ((await createAsset(owner, { ...chillerBody, name: 'Pump B' }).then((r) => r.json())) as { data: Asset }).data;
    let defect = ((await h.call(`/assets/${asset.id}/defects`, { tok: owner, org: ACME, method: 'POST', body: { title: 'Leak' } }).then((r) => r.json())) as { data: Defect }).data;
    // Owner resolves it directly (open → resolved is allowed).
    const resolved = await h.call(`/assets/defects/${defect.id}/resolve`, { tok: owner, org: ACME, method: 'POST', body: { resolution: 'Tightened seal' }, headers: { 'if-match': String(defect.version) } });
    defect = ((await resolved.json()) as { data: Defect }).data;
    // Same owner tries to close → refused.
    expect((await h.call(`/assets/defects/${defect.id}/close`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(defect.version) } })).status).toBe(403);
  });

  it('cannot decommission an asset with an open defect, but can once closed', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    let asset = ((await createAsset(owner, { ...chillerBody, name: 'Panel C' }).then((r) => r.json())) as { data: Asset }).data;
    let defect = ((await h.call(`/assets/${asset.id}/defects`, { tok: engineer, org: ACME, method: 'POST', body: { title: 'Tripping' } }).then((r) => r.json())) as { data: Defect }).data;

    const blocked = await h.call(`/assets/${asset.id}/decommission`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(asset.version) } });
    expect(blocked.status).toBe(400); // a non-closed defect blocks decommissioning

    // Engineer resolves; owner (a different person, with asset:verify) closes.
    defect = ((await h.call(`/assets/defects/${defect.id}/resolve`, { tok: engineer, org: ACME, method: 'POST', body: { resolution: 'Reset breaker' }, headers: { 'if-match': String(defect.version) } }).then((r) => r.json())) as { data: Defect }).data;
    await h.call(`/assets/defects/${defect.id}/close`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(defect.version) } });

    // Refetch the asset for its current version, then decommission.
    asset = (await getAsset(owner, asset.id)).data.asset;
    const ok = await h.call(`/assets/${asset.id}/decommission`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(asset.version) } });
    expect(ok.status).toBe(201); // POST action — the API returns 201 by convention
    expect(((await ok.json()) as { data: Asset }).data.status).toBe('decommissioned');
  });

  it('warranty/defect-liability analytics rolls up coverage and the open-defect exposure', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    // An asset under warranty (60 days left) with an open defect raised while covered.
    const asset = ((await createAsset(owner, { ...chillerBody, name: `Analytics Asset ${Date.now()}` }).then((r) => r.json())) as { data: Asset }).data;
    const raised = await h.call(`/assets/${asset.id}/defects`, { tok: engineer, org: ACME, method: 'POST', body: { title: 'Compressor noise', severity: 'high' } });
    expect(raised.status).toBe(201);

    interface Analytics {
      totalAssets: number; active: number; decommissioned: number;
      underWarranty: number; warrantyExpiringSoon: number; inDlp: number; dlpExpiringSoon: number;
      defectsTotal: number; openDefects: number; openSerious: number; recoverableOpenDefects: number;
    }
    const res = await h.call(`/assets/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.underWarranty).toBeGreaterThanOrEqual(1);
    expect(a.openDefects).toBeGreaterThanOrEqual(1);
    expect(a.openSerious).toBeGreaterThanOrEqual(1); // the 'high' defect
    expect(a.recoverableOpenDefects).toBeGreaterThanOrEqual(1); // raised while under warranty

    // asset:read gates it — a worker (no asset:read) is refused.
    expect((await h.call(`/assets/analytics?projectId=${PROJECT}`, { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
  });

  it('isolates tenants — another org never sees this org’s assets [§15.17]', async () => {
    const owner = await h.token(OWNER);
    await createAsset(owner, { ...chillerBody, name: 'Isolated' });
    const other = await h.call('/assets?projectId=' + PROJECT, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: Asset[] }).data).toHaveLength(0);
  });
});
