/**
 * HTTP e2e for the audit-log viewer. Against a real database through the
 * restricted runtime role. Every mutating module writes to audit_log; this
 * reads it back:
 *   • audit:read gates the endpoints (the engineer is refused);
 *   • an auditable action (creating a project) appears in the trail with its
 *     actor resolved, and is findable by resource and by action family;
 *   • offset pagination reports hasMore and advances;
 *   • facets list the resource types / action families present;
 *   • cross-tenant isolation — another org's trail never shows this org's entry.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Entry { id: string; action: string; resource_type: string; resource_id: string | null; actor_id: string | null; actor_email: string | null; created_at: string }
interface Page { items: Entry[]; limit: number; offset: number; hasMore: boolean }

d('HTTP e2e — audit log viewer', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const createProject = async (tok: string, name: string): Promise<string> =>
    ((await (await h.call('/projects', { tok, org: ACME, method: 'POST', body: { name } })).json()) as { data: { id: string } }).data.id;
  const audit = async (tok: string, qs = '', org = ACME): Promise<Page> =>
    ((await (await h.call(`/audit${qs}`, { tok, org })).json()) as { data: Page }).data;

  it('audit:read gates the endpoints', async () => {
    expect((await h.call('/audit', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    expect((await h.call('/audit', { tok: await h.token(OWNER), org: ACME })).status).toBe(200);
  });

  it('records an auditable action with its actor, findable by resource and action', async () => {
    const owner = await h.token(OWNER);
    const projectId = await createProject(owner, `Audit Project ${Date.now()}`);

    const byResource = await audit(owner, `?resourceType=project&resourceId=${projectId}`);
    expect(byResource.items).toHaveLength(1);
    const entry = byResource.items[0];
    expect(entry.action).toBe('project.create');
    expect(entry.resource_type).toBe('project');
    expect(entry.actor_id).toBe(OWNER);
    expect(entry.actor_email).toBeTruthy(); // actor resolved via app_users join
    expect(entry.created_at).toBeTruthy();

    // Action-family prefix filter includes it.
    const byAction = await audit(owner, `?action=project&resourceId=${projectId}`);
    expect(byAction.items.some((e) => e.action === 'project.create')).toBe(true);
  });

  it('pages with offset and reports hasMore', async () => {
    const owner = await h.token(OWNER);
    // Ensure at least two entries exist in the org.
    await createProject(owner, `Audit Pager A ${Date.now()}`);
    await createProject(owner, `Audit Pager B ${Date.now()}`);

    const first = await audit(owner, '?limit=1');
    expect(first.items).toHaveLength(1);
    expect(first.limit).toBe(1);
    expect(first.hasMore).toBe(true);

    const second = await audit(owner, '?limit=1&offset=1');
    expect(second.items).toHaveLength(1);
    expect(second.offset).toBe(1);
    expect(second.items[0].id).not.toBe(first.items[0].id); // a different row
  });

  it('exposes facets for filter UIs', async () => {
    const owner = await h.token(OWNER);
    await createProject(owner, `Audit Facet ${Date.now()}`);
    const res = await h.call('/audit/facets', { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const f = ((await res.json()) as { data: { resourceTypes: string[]; actions: string[] } }).data;
    expect(f.resourceTypes).toContain('project');
    expect(f.actions).toContain('project');
  });

  it('isolates tenants — another org never sees this org’s entries [§15.17]', async () => {
    const owner = await h.token(OWNER);
    const projectId = await createProject(owner, `Audit Isolation ${Date.now()}`);
    // GLOBEX owner, scoped to GLOBEX, cannot see the ACME entry.
    const other = await audit(await h.token(GLOBEX_OWNER), `?resourceType=project&resourceId=${projectId}`, GLOBEX);
    expect(other.items).toHaveLength(0);
  });
});
