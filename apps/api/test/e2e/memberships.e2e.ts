/**
 * HTTP e2e for member & role administration. Against a real database through the
 * restricted runtime role. The point of interest is that a role or status change
 * actually flows through the guard chain:
 *   • membership:administer gates every endpoint (the engineer is refused);
 *   • promoting a member grants the new role's permissions immediately, and
 *     demoting removes them (checked by calling a permission-gated route);
 *   • suspending a member cuts their access at the tenant guard; reactivating
 *     restores it;
 *   • an admin cannot change / suspend / revoke their own membership;
 *   • cross-tenant isolation: the member list is the active org's only.
 *
 * The last-active-owner guard is unit-tested (it needs a second real owner and
 * collides with self-protection over HTTP), so it is not re-asserted here.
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
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Member { user_id: string; primary_role: string; status: string; roles: string[] }

d('HTTP e2e — member & role administration', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const setRole = (tok: string, userId: string, roleKey: string) =>
    h.call(`/memberships/${userId}/role`, { tok, org: ACME, method: 'PATCH', body: { roleKey } });
  const act = (tok: string, userId: string, action: string) =>
    h.call(`/memberships/${userId}/${action}`, { tok, org: ACME, method: 'POST' });
  const list = async (tok: string, org = ACME): Promise<Member[]> =>
    ((await (await h.call('/memberships', { tok, org })).json()) as { data: Member[] }).data;

  it('membership:administer gates the endpoints', async () => {
    expect((await h.call('/memberships', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    const owner = await h.token(OWNER);
    const res = await h.call('/memberships', { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const members = ((await res.json()) as { data: Member[] }).data;
    expect(members.map((m) => m.user_id)).toEqual(expect.arrayContaining([OWNER, ENGINEER, CLIENT]));

    const roles = ((await (await h.call('/memberships/roles', { tok: owner, org: ACME })).json()) as { data: { key: string }[] }).data;
    expect(roles.map((r) => r.key)).toEqual(expect.arrayContaining(['OrganizationOwner', 'SiteEngineer', 'Worker', 'Client']));
  });

  it('a role change takes effect through the guard chain', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);
    // Baseline: the Client role lacks vendor:read.
    expect((await h.call('/vendors', { tok: client, org: ACME })).status).toBe(403);

    // Promote to SiteEngineer → vendor:read is now effective.
    const promoted = await setRole(owner, CLIENT, 'SiteEngineer');
    expect(promoted.status).toBe(200);
    expect(((await promoted.json()) as { data: Member }).data.roles).toEqual(['SiteEngineer']);
    expect((await h.call('/vendors', { tok: client, org: ACME })).status).toBe(200);

    // Demote back to Client → access removed again (and state restored for other tests).
    await setRole(owner, CLIENT, 'Client');
    expect((await h.call('/vendors', { tok: client, org: ACME })).status).toBe(403);
  });

  it('changing staff to Client restricts project visibility immediately', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    const created = await h.call('/projects', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'Other client project' },
    });
    expect(created.status).toBe(201);
    const listProjects = async () => ((await (await h.call('/projects', {
      tok: engineer, org: ACME,
    })).json()) as { data: unknown[] }).data;
    expect(await listProjects()).toHaveLength(2);
    expect((await setRole(owner, ENGINEER, 'Client')).status).toBe(200);
    expect(await listProjects()).toHaveLength(1);
    expect((await setRole(owner, ENGINEER, 'SiteEngineer')).status).toBe(200);
  });

  it('suspending a member cuts access at the tenant guard; reactivating restores it', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);
    expect((await h.call('/projects', { tok: client, org: ACME })).status).toBe(200);

    const sus = await act(owner, CLIENT, 'suspend');
    expect(sus.status).toBe(201);
    expect(((await sus.json()) as { data: Member }).data.status).toBe('suspended');
    // A suspended membership is no longer an active membership → 403 everywhere.
    expect((await h.call('/projects', { tok: client, org: ACME })).status).toBe(403);

    const re = await act(owner, CLIENT, 'reactivate');
    expect(re.status).toBe(201);
    expect((await h.call('/projects', { tok: client, org: ACME })).status).toBe(200);
    // A second reactivate is an invalid transition (already active).
    expect((await act(owner, CLIENT, 'reactivate')).status).toBe(400);
  });

  it('an admin cannot act on their own membership', async () => {
    const owner = await h.token(OWNER);
    expect((await setRole(owner, OWNER, 'Worker')).status).toBe(403);
    expect((await act(owner, OWNER, 'suspend')).status).toBe(403);
    expect((await act(owner, OWNER, 'revoke')).status).toBe(403);
  });

  it('rejects an unknown role key (400) and a non-member (404)', async () => {
    const owner = await h.token(OWNER);
    expect((await setRole(owner, CLIENT, 'Wizard')).status).toBe(400);
    expect((await act(owner, '00000000-0000-0000-0000-0000000000ff', 'suspend')).status).toBe(404);
  });

  it('isolates tenants — the member list is the active org’s only [§15.17]', async () => {
    const globexMembers = await list(await h.token(GLOBEX_OWNER), GLOBEX);
    expect(globexMembers.map((m) => m.user_id)).toContain(GLOBEX_OWNER);
    expect(globexMembers.map((m) => m.user_id)).not.toContain(OWNER);
    // GLOBEX owner cannot administer ACME (membership re-check defeats the claim).
    expect((await h.call('/memberships', { tok: await h.token(GLOBEX_OWNER), org: ACME })).status).toBe(403);
  });
});
