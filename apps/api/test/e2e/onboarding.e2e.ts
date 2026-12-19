/**
 * HTTP e2e for invitations + onboarding, including the §15.1 regression:
 * a verified user with NO membership gets no tenant access until they accept a
 * real invitation addressed to their email.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const ACME_OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ACME_ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';

d('HTTP e2e — invitations & onboarding', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('a verified user with no membership has NO access (§15.1)', async () => {
    const tok = await h.token(randomUUID(), 'newhire@acme.test');
    // No orgs
    const orgs = await h.call('/organizations', { tok });
    expect(((await orgs.json()) as { data: unknown[] }).data).toHaveLength(0);
    // Onboarding says onboarding is needed, with no invites yet
    const onb = await h.call('/onboarding', { tok });
    const body = (await onb.json()) as { data: { needsOnboarding: boolean; invitations: unknown[] } };
    expect(body.data.needsOnboarding).toBe(true);
    expect(body.data.invitations).toHaveLength(0);
    // Cannot touch any tenant's data
    expect((await h.call('/projects', { tok, org: ACME })).status).toBe(403);
  });

  it('a non-admin cannot create invitations (403) [§15.6]', async () => {
    const tok = await h.token(ACME_ENGINEER);
    const res = await h.call('/invitations', {
      tok,
      org: ACME,
      method: 'POST',
      body: { email: 'x@acme.test', roleKey: 'Worker' },
    });
    expect(res.status).toBe(403);
  });

  it('owner invites a new user, who then onboards and gains scoped access', async () => {
    const email = `newhire-${Date.now()}@acme.test`;
    const ownerTok = await h.token(ACME_OWNER);

    // Owner creates an invitation (SiteEngineer).
    const created = await h.call('/invitations', {
      tok: ownerTok,
      org: ACME,
      method: 'POST',
      body: { email, roleKey: 'SiteEngineer' },
    });
    expect([200, 201]).toContain(created.status);
    const token = ((await created.json()) as { data: { token: string } }).data.token;
    expect(token).toBeTruthy();

    // The invited user (verified email matches) sees the pending invite.
    const sub = randomUUID();
    const userTok = await h.token(sub, email);
    const onb = await h.call('/onboarding', { tok: userTok });
    const onbBody = (await onb.json()) as { data: { invitations: { org_id: string }[] } };
    expect(onbBody.data.invitations.map((i) => i.org_id)).toContain(ACME);

    // Accept.
    const accept = await h.call('/onboarding/accept', {
      tok: userTok,
      method: 'POST',
      body: { token },
    });
    expect([200, 201]).toContain(accept.status);
    const acceptBody = (await accept.json()) as { data: { orgId: string } };
    expect(acceptBody.data.orgId).toBe(ACME);

    // Now a member: org visible, projects readable (SiteEngineer), but not creatable.
    const orgs = await h.call('/organizations', { tok: userTok });
    expect(((await orgs.json()) as { data: { id: string }[] }).data.map((o) => o.id)).toContain(ACME);
    expect((await h.call('/projects', { tok: userTok, org: ACME })).status).toBe(200);
    const create = await h.call('/projects', {
      tok: userTok,
      org: ACME,
      method: 'POST',
      body: { name: 'engineer cannot create' },
    });
    expect(create.status).toBe(403);

    // Re-accepting a consumed invite fails.
    const reaccept = await h.call('/onboarding/accept', {
      tok: userTok,
      method: 'POST',
      body: { token },
    });
    expect(reaccept.status).toBe(400);
  });

  it('limits a newly invited client to the assigned project and its own permissions', async () => {
    const email = 'design-review@example.test';
    const owner = await h.token(ACME_OWNER);
    const projectId = 'aaaa0003-0000-0000-0000-000000000001';
    const other = await h.call('/projects', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'Private studio' },
    });
    expect(other.status).toBe(201);
    const invite = await h.call('/invitations', {
      tok: owner, org: ACME, method: 'POST', body: { email, roleKey: 'Client', projectId },
    });
    const { token } = ((await invite.json()) as { data: { token: string } }).data;
    const tok = await h.token(randomUUID(), email);
    expect((await h.call('/onboarding/accept', { tok, method: 'POST', body: { token } })).status).toBe(201);
    const projects = await h.call('/projects', { tok, org: ACME });
    expect(((await projects.json()) as { data: { id: string }[] }).data.map(p => p.id)).toEqual([projectId]);
    const path = '/organizations/active/permissions';
    expect((await h.call(path, { tok })).status).toBe(403);
    const access = await h.call(path, { tok, org: ACME });
    const keys = ((await access.json()) as { data: string[] }).data;
    expect(keys).toContain('handover:accept');
    expect(keys).not.toContain('finance:read');
  });

  it('a leaked token cannot be redeemed by a different email (403)', async () => {
    const ownerTok = await h.token(ACME_OWNER);
    const email = `intended-${Date.now()}@acme.test`;
    const created = await h.call('/invitations', {
      tok: ownerTok,
      org: ACME,
      method: 'POST',
      body: { email, roleKey: 'Worker' },
    });
    const token = ((await created.json()) as { data: { token: string } }).data.token;

    // Attacker with a different verified email tries to redeem it.
    const attackerTok = await h.token(randomUUID(), `attacker-${Date.now()}@evil.test`);
    const res = await h.call('/onboarding/accept', {
      tok: attackerTok,
      method: 'POST',
      body: { token },
    });
    expect(res.status).toBe(403);
  });
});
