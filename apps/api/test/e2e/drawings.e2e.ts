/**
 * HTTP e2e for the drawing register: register drawings (unique number), add
 * revisions with a verified file (reusing the media pipeline), approval with
 * automatic superseding of the previous revision, permission boundaries, and
 * cross-tenant isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';
import { InMemoryStorage } from './in-memory-storage';
import { STORAGE_PORT } from '../../src/modules/media/storage/storage.port';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Drawing { id: string; number: string; status: string; current_revision_id: string | null }
interface Revision { id: string; revision: string; status: string; superseded?: boolean }

d('HTTP e2e — drawing register', () => {
  let h: E2EHarness;
  const storage = new InMemoryStorage();
  beforeAll(async () => {
    process.env.MEDIA_SCAN_MODE = 'trusted_dev';
    h = await createHarness({ overrides: [{ token: STORAGE_PORT, value: storage }] });
  });
  afterAll(async () => {
    await h?.close();
  });

  /** Reserve → upload (simulated) → finalize a verified document; return its id. */
  async function makeDoc(tok: string): Promise<string> {
    const r = (await (await h.call('/media/reserve', {
      tok, org: ACME, method: 'POST',
      body: { projectId: PROJECT, kind: 'document', contentType: 'application/pdf', byteSize: 2048, filename: 'dwg.pdf' },
    })).json()) as { data: { asset: { id: string }; upload: { bucket: string; path: string } } };
    storage.put(r.data.upload.bucket, r.data.upload.path, { size: 2048, contentType: 'application/pdf' });
    await h.call(`/media/${r.data.asset.id}/finalize`, { tok, org: ACME, method: 'POST', body: {} });
    return r.data.asset.id;
  }

  async function createDrawing(tok: string, number: string) {
    return h.call('/drawings', {
      tok, org: ACME, method: 'POST',
      body: { projectId: PROJECT, number, title: `Plan ${number}`, discipline: 'architectural' },
    });
  }
  async function addRevision(tok: string, drawingId: string, revision: string, mediaAssetId?: string) {
    return h.call(`/drawings/${drawingId}/revisions`, {
      tok, org: ACME, method: 'POST', body: { revision, mediaAssetId },
    });
  }

  let drawingId: string;

  it('engineer registers a drawing; duplicate number is rejected (409)', async () => {
    const res = await createDrawing(await h.token(ENGINEER), 'A-101');
    expect([200, 201]).toContain(res.status);
    drawingId = ((await res.json()) as { data: Drawing }).data.id;
    expect((await createDrawing(await h.token(ENGINEER), 'A-101')).status).toBe(409);
  });

  it('client without drawing:read cannot list (403)', async () => {
    const res = await h.call(`/drawings?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(res.status).toBe(403);
  });

  it('rejects a revision whose media is not on this project (400)', async () => {
    const res = await addRevision(await h.token(ENGINEER), drawingId, 'A', randomUUID());
    expect(res.status).toBe(400);
  });

  it('adds revisions with verified files; engineer cannot approve; owner approves and supersedes', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const docA = await makeDoc(eng);
    const docB = await makeDoc(eng);

    const revA = ((await (await addRevision(eng, drawingId, 'A', docA)).json()) as { data: Revision }).data;
    const revB = ((await (await addRevision(eng, drawingId, 'B', docB)).json()) as { data: Revision }).data;
    expect(revA.status).toBe('draft');

    // engineer lacks drawing:approve
    expect((await h.call(`/drawings/${drawingId}/revisions/${revA.id}/approve`, { tok: eng, org: ACME, method: 'POST' })).status).toBe(403);

    // owner approves A → current
    const aApproved = await h.call(`/drawings/${drawingId}/revisions/${revA.id}/approve`, { tok: owner, org: ACME, method: 'POST' });
    expect(aApproved.status).toBe(201);

    // owner approves B → B current, A superseded
    const bApproved = await h.call(`/drawings/${drawingId}/revisions/${revB.id}/approve`, { tok: owner, org: ACME, method: 'POST' });
    expect(bApproved.status).toBe(201);

    const detail = (await (await h.call(`/drawings/${drawingId}`, { tok: owner, org: ACME })).json()) as {
      data: { drawing: Drawing; revisions: Revision[] };
    };
    expect(detail.data.drawing.current_revision_id).toBe(revB.id);
    expect(detail.data.drawing.status).toBe('approved');
    expect(detail.data.revisions.find((r) => r.id === revA.id)?.status).toBe('superseded');
    expect(detail.data.revisions.find((r) => r.id === revB.id)?.status).toBe('approved');
  });

  it('re-approving an already-approved revision is rejected (409)', async () => {
    const owner = await h.token(OWNER);
    const detail = (await (await h.call(`/drawings/${drawingId}`, { tok: owner, org: ACME })).json()) as {
      data: { revisions: Revision[] };
    };
    const current = detail.data.revisions.find((r) => r.status === 'approved')!;
    const res = await h.call(`/drawings/${drawingId}/revisions/${current.id}/approve`, { tok: owner, org: ACME, method: 'POST' });
    expect(res.status).toBe(409);
  });

  it('another tenant cannot see this org’s drawings [§15.17]', async () => {
    const res = await h.call(`/drawings?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Drawing[] }).data).toHaveLength(0);
  });

  it('register lists each drawing with its current revision, counts and totals', async () => {
    const owner = await h.token(OWNER);

    interface RegItem { drawingId: string; number: string; currentRevision: string | null; revisionCount: number; supersededCount: number; pending: boolean; discipline: string }
    interface Register { totals: { drawings: number; approved: number; totalRevisions: number; superseded: number; byDiscipline: Record<string, number> }; drawings: RegItem[] }
    const register = async (tok: string): Promise<Register> =>
      ((await (await h.call(`/drawings/register?projectId=${PROJECT}`, { tok, org: ACME })).json()) as { data: Register }).data;

    const reg = await register(owner);
    // A-101 was driven to rev B approved (A superseded) earlier in this file.
    const a101 = reg.drawings.find((r) => r.drawingId === drawingId)!;
    expect(a101.number).toBe('A-101');
    expect(a101.currentRevision).toBe('B');
    expect(a101.revisionCount).toBeGreaterThanOrEqual(2);
    expect(a101.supersededCount).toBeGreaterThanOrEqual(1);
    expect(a101.pending).toBe(false);
    expect(reg.totals.drawings).toBeGreaterThanOrEqual(1);
    expect(reg.totals.approved).toBeGreaterThanOrEqual(1);
    expect(reg.totals.byDiscipline.architectural).toBeGreaterThanOrEqual(1);

    // projectId is required, and a client without drawing:read is refused.
    expect((await h.call('/drawings/register', { tok: owner, org: ACME })).status).toBe(400);
    expect((await h.call(`/drawings/register?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });
});
