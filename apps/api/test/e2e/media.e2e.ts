/**
 * HTTP e2e for media: two-stage reserve→finalize, validation (size/content-type),
 * scan gating, short-lived signed download (verified only), permission scoping,
 * and cross-tenant isolation. Uses an in-memory StoragePort double so the flow is
 * exercised without a live Supabase Storage backend.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

interface ReserveResp {
  asset: { id: string; status: string; content_type: string };
  upload: { bucket: string; path: string; url: string };
}

d('HTTP e2e — media (reserve/finalize/download)', () => {
  let h: E2EHarness;
  const storage = new InMemoryStorage();

  beforeAll(async () => {
    process.env.MEDIA_SCAN_MODE = 'trusted_dev'; // DEV/TEST ONLY: treats uploads as clean
    h = await createHarness({ overrides: [{ token: STORAGE_PORT, value: storage }] });
  });
  afterAll(async () => {
    await h?.close();
  });

  async function reserve(tok: string, body: object) {
    return h.call('/media/reserve', { tok, org: ACME, method: 'POST', body });
  }

  it('reserve rejects a disallowed content type (400)', async () => {
    const res = await reserve(await h.token(ENGINEER), {
      projectId: PROJECT, kind: 'image', contentType: 'application/zip', byteSize: 1000,
    });
    expect(res.status).toBe(400);
  });

  it('reserve rejects an oversized file (400)', async () => {
    const res = await reserve(await h.token(ENGINEER), {
      projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 999_999_999,
    });
    expect(res.status).toBe(400);
  });

  it('a client without media:create cannot reserve (403)', async () => {
    const res = await reserve(await h.token(CLIENT), {
      projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1000,
    });
    expect(res.status).toBe(403);
  });

  it('a non-member cannot reserve on the project (403)', async () => {
    const res = await reserve(await h.token(OWNER), {
      projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1000,
    });
    expect(res.status).toBe(403); // owner is not a project_member of this project
  });

  it('releases a reservation if storage cannot issue an upload URL', async () => {
    const tok = await h.token(ENGINEER);
    const signing = vi.spyOn(storage, 'createSignedUploadUrl').mockRejectedValueOnce(new Error('unavailable'));
    try {
      const response = await reserve(tok, {
        projectId: PROJECT, kind: 'document', contentType: 'application/pdf', byteSize: 2048, filename: 'retry.pdf',
      });
      expect(response.status).toBe(503);
      const mine = await h.call('/media/mine', { tok, org: ACME });
      const files = ((await mine.json()) as { data: { filename: string }[] }).data;
      expect(files.some((file) => file.filename === 'retry.pdf')).toBe(false);
    } finally {
      signing.mockRestore();
    }
  });

  it('full happy path: reserve → upload → finalize (verified) → listed → signed download', async () => {
    const tok = await h.token(ENGINEER);
    const r = (await (await reserve(tok, {
      projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 2048, filename: 'site.jpg',
    })).json()) as { data: ReserveResp };
    expect(r.data.asset.status).toBe('reserved');

    // Simulate the client uploading the bytes to the signed URL.
    storage.put(r.data.upload.bucket, r.data.upload.path, { size: 2048, contentType: 'image/jpeg' });

    const fin = await h.call(`/media/${r.data.asset.id}/finalize`, { tok, org: ACME, method: 'POST', body: {} });
    expect([200, 201]).toContain(fin.status);
    expect(((await fin.json()) as { data: { status: string; scan_status: string } }).data.status).toBe('verified');

    const list = await h.call(`/media?projectId=${PROJECT}`, { tok, org: ACME });
    const ids = ((await list.json()) as { data: { id: string }[] }).data.map((m) => m.id);
    expect(ids).toContain(r.data.asset.id);

    const dl = await h.call(`/media/${r.data.asset.id}/download`, { tok, org: ACME });
    expect(dl.status).toBe(200);
    expect(((await dl.json()) as { data: { url: string } }).data.url).toMatch(/^memory:\/\/download\//);
  });

  it('finalize fails if the object was never uploaded (400); asset stays unavailable', async () => {
    const tok = await h.token(ENGINEER);
    const r = (await (await reserve(tok, {
      projectId: PROJECT, kind: 'image', contentType: 'image/png', byteSize: 500,
    })).json()) as { data: ReserveResp };
    // No storage.put — object not uploaded.
    const fin = await h.call(`/media/${r.data.asset.id}/finalize`, { tok, org: ACME, method: 'POST', body: {} });
    expect(fin.status).toBe(400);

    // Not downloadable (gated).
    const dl = await h.call(`/media/${r.data.asset.id}/download`, { tok, org: ACME });
    expect(dl.status).toBe(409);
  });

  it('finalize rejects a size mismatch; the asset is quarantined, not downloadable', async () => {
    const tok = await h.token(ENGINEER);
    const r = (await (await reserve(tok, {
      projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1000,
    })).json()) as { data: ReserveResp };
    storage.put(r.data.upload.bucket, r.data.upload.path, { size: 999, contentType: 'image/jpeg' }); // wrong size

    const fin = await h.call(`/media/${r.data.asset.id}/finalize`, { tok, org: ACME, method: 'POST', body: {} });
    expect(fin.status).toBe(400);

    const dl = await h.call(`/media/${r.data.asset.id}/download`, { tok, org: ACME });
    expect(dl.status).toBe(409);
  });

  it('another tenant cannot see this org’s media [§15.17]', async () => {
    const res = await h.call(`/media?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown[] }).data).toHaveLength(0);
  });
});
