/**
 * HTTP e2e for custom role administration, against a real database through the
 * restricted runtime role. Points of interest:
 *   • membership:administer gates every endpoint (the engineer is refused);
 *   • the catalog + system roles are readable; built-in roles are read-only;
 *   • a created/assigned custom role's permissions take effect through the guard
 *     chain (a member gains vendor:read, then loses it when the role changes);
 *   • every architecture-firm preset applies cleanly (so its permission keys all
 *     resolve against the live catalog) and can be removed when unused;
 *   • a role in use cannot be deleted;
 *   • cross-tenant isolation: one org never sees another's custom roles.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';
import { ROLE_PRESETS } from '../../src/modules/roles/roles.presets';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface RoleDetail {
  id: string;
  key: string;
  name: string;
  is_system: boolean;
  permissions: string[];
  member_count: number;
}

d('HTTP e2e — custom role administration', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const listRoles = async (tok: string, org = ACME): Promise<RoleDetail[]> =>
    ((await (await h.call('/roles', { tok, org })).json()) as { data: RoleDetail[] }).data;

  it('membership:administer gates every endpoint', async () => {
    const eng = await h.token(ENGINEER);
    expect((await h.call('/roles', { tok: eng, org: ACME })).status).toBe(403);
    expect((await h.call('/roles/catalog', { tok: eng, org: ACME })).status).toBe(403);
    expect((await h.call('/roles/presets', { tok: eng, org: ACME })).status).toBe(403);
    expect((await h.call('/roles', { tok: eng, org: ACME, method: 'POST', body: { name: 'X', permissionKeys: ['task:read'] } })).status).toBe(403);
    expect((await h.call('/roles/starter-set', { tok: eng, org: ACME, method: 'POST' })).status).toBe(403);
  });

  it('lists system roles and exposes the permission catalog', async () => {
    const owner = await h.token(OWNER);
    const roles = await listRoles(owner);
    const owners = roles.find((r) => r.key === 'OrganizationOwner');
    expect(owners?.is_system).toBe(true);
    expect(owners!.permissions.length).toBeGreaterThan(100); // owner holds everything
    expect(roles.map((r) => r.key)).toEqual(expect.arrayContaining(['SiteEngineer', 'Worker', 'Client']));

    const catalog = ((await (await h.call('/roles/catalog', { tok: owner, org: ACME })).json()) as {
      data: { key: string; group: string }[];
    }).data;
    expect(catalog.length).toBeGreaterThan(100);
    expect(catalog.find((c) => c.key === 'rfi:answer')?.group).toBe('rfi');
  });

  it('creates a custom role whose permissions take effect, then edits it, then deletes it', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    // Baseline: Worker cannot read vendors.
    expect((await h.call('/vendors', { tok: worker, org: ACME })).status).toBe(403);

    // Create a custom role with vendor:read.
    const created = await h.call('/roles', {
      tok: owner, org: ACME, method: 'POST',
      body: { name: 'QA Reviewer', permissionKeys: ['task:read', 'vendor:read'] },
    });
    expect(created.status).toBe(201);
    const role = ((await created.json()) as { data: RoleDetail }).data;
    expect(role.is_system).toBe(false);
    expect(role.key).toBe('QAReviewer');
    expect(role.permissions).toEqual(expect.arrayContaining(['vendor:read', 'task:read']));

    // Assign it to the worker → vendor:read becomes effective.
    const assigned = await h.call(`/memberships/${WORKER}/role`, { tok: owner, org: ACME, method: 'PATCH', body: { roleKey: role.key } });
    expect(assigned.status).toBe(200);
    expect((await h.call('/vendors', { tok: worker, org: ACME })).status).toBe(200);

    // Deleting a role still in use is refused.
    expect((await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(409);

    // Edit the role to drop vendor:read → access removed through the guard chain.
    const edited = await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'PATCH', body: { permissionKeys: ['task:read'] } });
    expect(edited.status).toBe(200);
    expect((await h.call('/vendors', { tok: worker, org: ACME })).status).toBe(403);

    // Reassign the worker back to Worker, then the (now unused) role deletes.
    await h.call(`/memberships/${WORKER}/role`, { tok: owner, org: ACME, method: 'PATCH', body: { roleKey: 'Worker' } });
    expect((await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await listRoles(owner)).find((r) => r.id === role.id)).toBeUndefined();
  });

  it('built-in roles cannot be edited or deleted', async () => {
    const owner = await h.token(OWNER);
    const sys = (await listRoles(owner)).find((r) => r.key === 'SiteEngineer')!;
    // System roles have org_id null, so they are not editable by an org — 404/403.
    expect((await h.call(`/roles/${sys.id}`, { tok: owner, org: ACME, method: 'PATCH', body: { name: 'Hacked' } })).status).toBeGreaterThanOrEqual(400);
    expect((await h.call(`/roles/${sys.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBeGreaterThanOrEqual(400);
  });

  it('every architecture-firm preset applies against the live catalog', async () => {
    const owner = await h.token(OWNER);

    const presets = ((await (await h.call('/roles/presets', { tok: owner, org: ACME })).json()) as {
      data: { key: string; already_exists: boolean }[];
    }).data;
    expect(presets.map((p) => p.key)).toEqual(expect.arrayContaining(ROLE_PRESETS.map((p) => p.key)));
    expect(presets.every((p) => p.already_exists === false)).toBe(true);

    for (const preset of ROLE_PRESETS) {
      const res = await h.call(`/roles/presets/${preset.key}`, { tok: owner, org: ACME, method: 'POST' });
      expect(res.status, `apply ${preset.key}`).toBe(201);
      const role = ((await res.json()) as { data: RoleDetail }).data;
      expect(role.permissions.length, `${preset.key} perms`).toBe(preset.permissions.length);

      // Re-applying the same preset is a conflict…
      expect((await h.call(`/roles/presets/${preset.key}`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(409);
      // …and clean up so the suite is repeatable.
      expect((await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    }
  });

  it('the recommended starter set creates every preset in one click, idempotently', async () => {
    const owner = await h.token(OWNER);

    const applied = ((await (await h.call('/roles/starter-set', { tok: owner, org: ACME, method: 'POST' })).json()) as {
      data: { created: RoleDetail[]; skipped: { key: string }[] };
    }).data;
    // Every preset is accounted for (created now or already present).
    expect(applied.created.length + applied.skipped.length).toBe(ROLE_PRESETS.length);

    const after = await listRoles(owner);
    for (const preset of ROLE_PRESETS) {
      expect(after.find((r) => r.key === preset.key), `${preset.key} present`).toBeTruthy();
    }

    // Re-applying is a no-op: everything is skipped, nothing duplicated.
    const again = ((await (await h.call('/roles/starter-set', { tok: owner, org: ACME, method: 'POST' })).json()) as {
      data: { created: RoleDetail[]; skipped: { key: string }[] };
    }).data;
    expect(again.created.length).toBe(0);
    expect(again.skipped.length).toBe(ROLE_PRESETS.length);

    // Cleanup: remove the preset roles so the suite stays repeatable.
    const roles = await listRoles(owner);
    for (const preset of ROLE_PRESETS) {
      const role = roles.find((r) => r.key === preset.key);
      if (role) expect((await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    }
  });

  it('custom roles are isolated per organization', async () => {
    const owner = await h.token(OWNER);
    const created = await h.call('/roles', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'Acme Only', permissionKeys: ['task:read'] },
    });
    const role = ((await created.json()) as { data: RoleDetail }).data;

    const globex = await h.token(GLOBEX_OWNER);
    const globexRoles = await listRoles(globex, GLOBEX);
    expect(globexRoles.find((r) => r.key === 'AcmeOnly')).toBeUndefined();
    // Globex cannot touch Acme's role either.
    expect((await h.call(`/roles/${role.id}`, { tok: globex, org: GLOBEX, method: 'DELETE' })).status).toBeGreaterThanOrEqual(400);

    // cleanup
    expect((await h.call(`/roles/${role.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
  });
});
