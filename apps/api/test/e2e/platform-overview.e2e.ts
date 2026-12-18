/**
 * HTTP e2e for the cross-tenant platform console (phase 8). Against a real
 * database:
 *   • /platform/* is authorized only by the platform key (missing/wrong → 403);
 *   • overview aggregates across tenants (org count, lifecycle breakdown, purge
 *     queue, MRR from active priced plans);
 *   • organizations lists every tenant with its subscription + closure state;
 *   • a new signup on a priced plan is reflected in both (count up, MRR up).
 *
 * Seed starts with two orgs, both on custom-priced Enterprise (MRR 0).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const PLATFORM_KEY = 'platform_overview_e2e_key';
const PRO_CENTS = 1990000;

interface Overview {
  totalOrgs: number;
  subscriptions: { active: number; trialing: number; pastDue: number; suspended: number; canceled: number };
  pendingPurges: number;
  mrrCents: number;
}
interface PlatformOrg { orgId: string; slug: string; planCode: string | null; status: string | null; closureStatus: string }
interface Created { orgId: string; slug: string; plan: string }

d('HTTP e2e — platform overview', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_KEY = PLATFORM_KEY;
    h = await createHarness();
  });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const overview = (key?: string) =>
    h.call('/platform/overview', { headers: key ? { 'x-platform-key': key } : {} });

  it('rejects without a valid platform key', async () => {
    expect((await overview()).status).toBe(403);
    expect((await overview('nope')).status).toBe(403);
    expect((await h.call('/platform/organizations')).status).toBe(403);
  });

  it('aggregates across tenants and reflects a new priced signup', async () => {
    const before = await json<Overview>(await overview(PLATFORM_KEY));
    expect(before.totalOrgs).toBeGreaterThanOrEqual(2); // Acme + Globex seeded
    expect(before.subscriptions.active).toBeGreaterThanOrEqual(2);
    expect(before.mrrCents).toBe(0); // both seeded orgs are custom-priced Enterprise

    // A brand-new user signs up on the Pro plan.
    const tok = await h.token(randomUUID(), `op-${Date.now()}@example.test`);
    const created = await json<Created>(
      await h.call('/onboarding/organizations', { tok, method: 'POST', body: { name: 'Metrics Co', plan: 'pro' } }),
    );
    expect(created.plan).toBe('pro');

    const after = await json<Overview>(await overview(PLATFORM_KEY));
    expect(after.totalOrgs).toBe(before.totalOrgs + 1);
    expect(after.subscriptions.active).toBe(before.subscriptions.active + 1);
    expect(after.mrrCents).toBe(before.mrrCents + PRO_CENTS); // Pro fee now counted

    // The roster lists the new org with its plan + closure state.
    const orgs = await json<PlatformOrg[]>(
      await h.call('/platform/organizations', { headers: { 'x-platform-key': PLATFORM_KEY } }),
    );
    const mine = orgs.find((o) => o.orgId === created.orgId);
    expect(mine).toBeTruthy();
    expect(mine).toMatchObject({ slug: created.slug, planCode: 'pro', status: 'active', closureStatus: 'none' });
  });
});
