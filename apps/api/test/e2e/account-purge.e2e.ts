/**
 * HTTP e2e for account purge (phase 8), the irreversible end of offboarding.
 * Against a real database through the restricted runtime role:
 *   • self-purge is refused while the closure grace period is live;
 *   • once grace has lapsed, self-purge erases the tenant — afterwards the org
 *     is no longer accessible to its own owner (membership is gone);
 *   • the cross-tenant platform sweep purges every grace-lapsed org and is
 *     authorized only by the platform key (missing/wrong key → 403);
 *   • purge only ever targets a pending, grace-lapsed closure (the SECURITY
 *     DEFINER function re-checks), so a live tenant can never be erased.
 *
 * Grace dates are backdated directly in the DB (tenant-scoped, like the app).
 * This file erases Acme and Globex, so it is self-contained — each e2e file runs
 * against its own freshly reset database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

const PLATFORM_KEY = 'platform_e2e_key';

interface Closure { status: string; scheduledPurgeAt?: string }
interface PurgeResult { orgId: string; purged: boolean; orgName: string | null; rowCounts: Record<string, number> }
interface SweepResult { count: number; purged: PurgeResult[] }

/** Backdate an org's closure purge date into the past (tenant-scoped, as the app). */
async function backdateClosure(orgId: string): Promise<void> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('app.current_org', $1, true)", [orgId]);
    await c.query(
      "update org_closures set scheduled_purge_at = now() - interval '1 day' where org_id = $1",
      [orgId],
    );
    await c.query('commit');
  } finally {
    await c.end();
  }
}

d('HTTP e2e — account purge', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_KEY = PLATFORM_KEY;
    h = await createHarness();
  });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const close = (tok: string, org: string) =>
    h.call('/account/close', { tok, org, method: 'POST', body: {} });
  const purgeSelf = (tok: string, org: string) =>
    h.call('/account/purge', { tok, org, method: 'POST' });
  const platformTick = (key?: string) =>
    h.call('/platform/account-purge/tick', {
      method: 'POST',
      headers: key ? { 'x-platform-key': key } : {},
    });

  it('gates self-purge by org:administer', async () => {
    expect((await purgeSelf(await h.token(ENGINEER), ACME)).status).toBe(403);
  });

  it('refuses self-purge with no pending closure, and while grace is live', async () => {
    const owner = await h.token(OWNER);
    // No closure yet → 400.
    expect((await purgeSelf(owner, ACME)).status).toBe(400);
    // Close → pending with a future grace date; purge still refused.
    await close(owner, ACME);
    expect((await json<Closure>(await h.call('/account/closure', { tok: owner, org: ACME }))).status).toBe('pending');
    expect((await purgeSelf(owner, ACME)).status).toBe(400);
  });

  it('rejects the platform sweep without a valid key, and purges nothing when none are eligible', async () => {
    expect((await platformTick()).status).toBe(403);
    expect((await platformTick('wrong')).status).toBe(403);
    // Valid key but no grace-lapsed closures yet → count 0 (201, POST convention).
    const res = await platformTick(PLATFORM_KEY);
    expect(res.status).toBe(201);
    expect((await json<SweepResult>(res)).count).toBe(0);
  });

  it('purges grace-lapsed tenants via the platform sweep', async () => {
    const g = await h.token(GLOBEX_OWNER);
    await close(g, GLOBEX);
    await backdateClosure(GLOBEX);

    const sweep = await json<SweepResult>(await platformTick(PLATFORM_KEY));
    expect(sweep.count).toBeGreaterThanOrEqual(1);
    const globex = sweep.purged.find((p) => p.orgId === GLOBEX);
    expect(globex?.purged).toBe(true);
    expect(globex?.orgName).toBeTruthy();

    // Globex is gone: its owner no longer has access (membership cascaded away).
    expect((await h.call('/account/closure', { tok: g, org: GLOBEX })).status).toBe(403);
  });

  it('self-purges the tenant once grace has lapsed', async () => {
    const owner = await h.token(OWNER);
    // Acme was closed (pending) in an earlier test; backdate its grace window.
    await backdateClosure(ACME);

    const result = await json<PurgeResult>(await purgeSelf(owner, ACME));
    expect(result.purged).toBe(true);
    expect(result.orgName).toBeTruthy();
    expect(result.rowCounts).toHaveProperty('projects');

    // Acme is erased: the owner can no longer reach it.
    expect((await h.call('/account/closure', { tok: owner, org: ACME })).status).toBe(403);
    expect((await h.call('/subscription', { tok: owner, org: ACME })).status).toBe(403);
  });
});
