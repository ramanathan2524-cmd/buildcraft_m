/**
 * HTTP e2e for storage-entitlement enforcement (phase 8). The `storageGb` plan
 * limit, previously only advertised, is now enforced at upload reservation:
 *   • an unlimited plan (seeded Enterprise) reserves freely;
 *   • on a limited plan (Free = 1 GB) a reservation that would exceed the limit
 *     is refused with 402 Payment Required;
 *   • upgrading back to an unlimited plan lifts the limit.
 *
 * Existing storage is pre-seeded directly (tenant-scoped, as the app) so the
 * limit can be crossed without uploading a gigabyte.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { createHarness, type E2EHarness } from './harness';
import { InMemoryStorage } from './in-memory-storage';
import { STORAGE_PORT } from '../../src/modules/media/storage/storage.port';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';
const ONE_GB = 1024 * 1024 * 1024;

/** Seed a reserved media object of `bytes` for Acme (tenant-scoped insert). */
async function seedStorage(bytes: number): Promise<void> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('app.current_org', $1, true)", [ACME]);
    await c.query(
      `insert into media_assets (org_id, project_id, kind, bucket, storage_path, content_type, reserved_size_bytes, status)
         values (current_org_id(), $1, 'image', 'media', $2, 'image/jpeg', $3, 'reserved')`,
      [PROJECT, `${ACME}/seed/${Date.now()}-${Math.random()}.jpg`, bytes],
    );
    await c.query('commit');
  } finally {
    await c.end();
  }
}

d('HTTP e2e — storage entitlement enforcement', () => {
  let h: E2EHarness;
  const storage = new InMemoryStorage();

  beforeAll(async () => {
    h = await createHarness({ overrides: [{ token: STORAGE_PORT, value: storage }] });
  });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('allows reservation under an unlimited plan, and surfaces live usage', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    // Seed ~1 GB of existing storage; Enterprise (unlimited) is unaffected.
    await seedStorage(ONE_GB);

    const view = await json<{ storage?: { usedBytes: number; limitBytes: number | null } }>(
      await h.call('/subscription', { tok: owner, org: ACME }),
    );
    expect(view.storage?.usedBytes).toBeGreaterThanOrEqual(ONE_GB);
    expect(view.storage?.limitBytes).toBeNull(); // enterprise = unlimited

    const ok = await h.call('/media/reserve', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1024 * 1024 },
    });
    expect(ok.status).toBe(201);
  });

  it('refuses a reservation that would exceed a limited plan, and an upgrade lifts it', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);

    // Downgrade to Free (1 GB). ~1 GB is already used (seeded above), so any
    // further reservation exceeds the limit → 402.
    await h.call('/subscription/plan', { tok: owner, org: ACME, method: 'POST', body: { planCode: 'free' } });
    const blocked = await h.call('/media/reserve', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1024 * 1024 },
    });
    expect(blocked.status).toBe(402);

    // The subscription view reports the Free limit now.
    const view = await json<{ storage?: { limitBytes: number | null } }>(
      await h.call('/subscription', { tok: owner, org: ACME }),
    );
    expect(view.storage?.limitBytes).toBe(ONE_GB);

    // Upgrading back to Enterprise (unlimited) lifts the limit → 201.
    await h.call('/subscription/plan', { tok: owner, org: ACME, method: 'POST', body: { planCode: 'enterprise' } });
    const ok = await h.call('/media/reserve', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, kind: 'image', contentType: 'image/jpeg', byteSize: 1024 * 1024 },
    });
    expect(ok.status).toBe(201);
  });
});
