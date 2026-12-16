/**
 * HTTP e2e for account offboarding (phase 8). Against a real database through
 * the restricted runtime role:
 *   • org:administer gates every route (Owner only; engineer/worker refused);
 *   • export returns a tenant-scoped JSON snapshot (org, subscription, invoices,
 *     members, projects, counts) — and only the caller's own org;
 *   • close cancels the subscription and records a pending closure with a grace
 *     purge date; reopen (within grace) reactivates; status reflects each step;
 *   • closure is tenant-isolated (Globex closing does not affect Acme).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Export {
  org: { id: string; name: string; slug: string } | null;
  subscription: { plan_code: string; status: string } | null;
  members: { email: string | null; primary_role: string }[];
  projects: { id: string; name: string }[];
  counts: Record<string, number>;
}
interface Closure {
  status: 'active' | 'pending' | 'canceled' | 'purged';
  scheduledPurgeAt?: string;
  reason?: string | null;
}
interface SubView { subscription: { status: string } }

d('HTTP e2e — account offboarding', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('gates every route by org:administer', async () => {
    for (const path of ['/account/export', '/account/closure']) {
      expect((await h.call(path, { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
      expect((await h.call(path, { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    }
    expect((await h.call('/account/close', { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);
  });

  it('exports a tenant-scoped account snapshot', async () => {
    const owner = await h.token(OWNER);
    const ex = await json<Export>(await h.call('/account/export', { tok: owner, org: ACME }));
    expect(ex.org?.slug).toBe('acme');
    expect(ex.subscription?.plan_code).toBe('enterprise');
    expect(ex.members.length).toBeGreaterThanOrEqual(4); // Acme seeds 4 members
    expect(ex.projects.length).toBeGreaterThanOrEqual(1);
    expect(ex.counts.projects).toBeGreaterThanOrEqual(1);
    // The export is the caller's org only — Globex owner sees Globex, not Acme.
    const gex = await json<Export>(await h.call('/account/export', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX }));
    expect(gex.org?.slug).toBe('globex');
  });

  it('closes with a grace period and reopens within it', async () => {
    const owner = await h.token(OWNER);

    // Initially active (no closure).
    expect((await json<Closure>(await h.call('/account/closure', { tok: owner, org: ACME }))).status).toBe('active');

    // Close → pending with a future purge date; the subscription is canceled.
    const closed = await json<Closure>(
      await h.call('/account/close', { tok: owner, org: ACME, method: 'POST', body: { reason: 'Project finished' } }),
    );
    expect(closed.status).toBe('pending');
    expect(new Date(closed.scheduledPurgeAt!).getTime()).toBeGreaterThan(Date.now());
    expect(closed.reason).toBe('Project finished');
    const subAfterClose = await json<SubView>(await h.call('/subscription', { tok: owner, org: ACME }));
    expect(subAfterClose.subscription.status).toBe('canceled');

    // Status reflects the pending closure.
    expect((await json<Closure>(await h.call('/account/closure', { tok: owner, org: ACME }))).status).toBe('pending');

    // Reopen within grace → active again, subscription reactivated.
    const reopened = await json<Closure>(await h.call('/account/reopen', { tok: owner, org: ACME, method: 'POST' }));
    expect(reopened.status).toBe('active');
    expect((await json<Closure>(await h.call('/account/closure', { tok: owner, org: ACME }))).status).toBe('active');
    const subAfterReopen = await json<SubView>(await h.call('/subscription', { tok: owner, org: ACME }));
    expect(subAfterReopen.subscription.status).toBe('active');

    // Reopening when there is no pending closure is refused.
    expect((await h.call('/account/reopen', { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);
  });

  it('isolates closure between tenants', async () => {
    const g = await h.token(GLOBEX_OWNER);
    await h.call('/account/close', { tok: g, org: GLOBEX, method: 'POST', body: {} });
    // Globex is now pending…
    expect((await json<Closure>(await h.call('/account/closure', { tok: g, org: GLOBEX }))).status).toBe('pending');
    // …but Acme is unaffected.
    expect((await json<Closure>(await h.call('/account/closure', { tok: await h.token(OWNER), org: ACME }))).status).toBe('active');
    // Clean up so later cross-file expectations about Globex hold (file-isolated DB anyway).
    await h.call('/account/reopen', { tok: g, org: GLOBEX, method: 'POST' });
  });
});
