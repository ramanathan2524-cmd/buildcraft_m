/**
 * HTTP e2e for self-service organization signup (phase 8). Against a real
 * database through the restricted runtime role:
 *   • an authenticated user with NO org creates one and becomes its
 *     OrganizationOwner (full permissions), with the org auto-provisioned on the
 *     Free plan (active);
 *   • the slug is derived from the name, and an explicit duplicate slug is
 *     refused (409) while auto-derived collisions resolve to distinct slugs;
 *   • the new owner immediately has owner-gated access and the Free entitlements
 *     (e.g. the 1-project limit) apply;
 *   • a too-short name is rejected (400).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

interface Created { orgId: string; slug: string; plan: string }
interface SubView {
  subscription: { planCode: string; status: string };
  entitlements: { active: boolean; limits: { projects: number | null } };
}

d('HTTP e2e — organization signup', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const create = (tok: string, body: object) =>
    h.call('/onboarding/organizations', { tok, method: 'POST', body });

  it('lets a brand-new user create an org and own it, provisioned on Free', async () => {
    const tok = await h.token(randomUUID(), `founder-${Date.now()}@example.test`);

    // Before: no orgs, onboarding needed.
    expect(((await (await h.call('/organizations', { tok })).json()) as { data: unknown[] }).data).toHaveLength(0);

    const created = await json<Created>(await create(tok, { name: 'Summit Builders' }));
    expect(created.orgId).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.slug).toBe('summit-builders');
    expect(created.plan).toBe('free');

    // After: the user is now a member (owner) of exactly one org.
    const onb = (await (await h.call('/onboarding', { tok })).json()) as {
      data: { needsOnboarding: boolean; memberships: { org_id: string; primary_role: string }[] };
    };
    expect(onb.data.needsOnboarding).toBe(false);
    expect(onb.data.memberships).toHaveLength(1);
    expect(onb.data.memberships[0]).toMatchObject({ org_id: created.orgId, primary_role: 'OrganizationOwner' });

    // Owner-gated routes work, and the subscription is Free + active.
    const sub = await json<SubView>(await h.call('/subscription', { tok, org: created.orgId }));
    expect(sub.subscription.planCode).toBe('free');
    expect(sub.subscription.status).toBe('active');
    expect(sub.entitlements.active).toBe(true);
    expect(sub.entitlements.limits.projects).toBe(1); // Free plan limit applies immediately

    // org:administer is granted (owner) — account closure status reads 'active'.
    expect((await h.call('/account/closure', { tok, org: created.orgId })).status).toBe(200);
  });

  it('derives unique slugs for same-named orgs, and refuses an explicit duplicate', async () => {
    const a = await h.token(randomUUID(), `a-${Date.now()}@example.test`);
    const b = await h.token(randomUUID(), `b-${Date.now()}@example.test`);

    const first = await json<Created>(await create(a, { name: 'Apex Contracting', slug: 'apex-co' }));
    expect(first.slug).toBe('apex-co');

    // Same explicit slug → 409.
    expect((await create(b, { name: 'Apex Contracting', slug: 'apex-co' })).status).toBe(409);

    // Same name, no slug → auto-resolves to a distinct slug.
    const second = await json<Created>(await create(b, { name: 'Apex Contracting' }));
    expect(second.slug).not.toBe(first.slug);
    expect(second.slug.startsWith('apex-contracting')).toBe(true);
  });

  it('rejects a too-short name', async () => {
    const tok = await h.token(randomUUID(), `c-${Date.now()}@example.test`);
    expect((await create(tok, { name: 'X' })).status).toBe(400);
  });

  it('can provision directly onto a paid plan', async () => {
    const tok = await h.token(randomUUID(), `pro-${Date.now()}@example.test`);
    const created = await json<Created>(await create(tok, { name: 'Pro Signup Co', plan: 'pro' }));
    expect(created.plan).toBe('pro');
    const sub = await json<SubView>(await h.call('/subscription', { tok, org: created.orgId }));
    expect(sub.subscription.planCode).toBe('pro');
    expect(sub.entitlements.limits.projects).toBe(25);

    // An unknown plan is refused.
    expect((await create(await h.token(randomUUID(), `d-${Date.now()}@example.test`), { name: 'Bad Plan Co', plan: 'platinum' })).status).toBe(400);
  });
});
