/**
 * HTTP e2e for the member-scoped project list `GET /projects/mine` — the mobile
 * worker view. The org-wide `GET /projects` needs `project:read` (which the
 * Worker role does NOT have, so a worker cannot use it at all); `/projects/mine`
 * is authorized by project membership instead, so a worker still sees exactly
 * the projects they are assigned to — and nothing else.
 *
 * Seed: Acme has one project (Acme Tower A) with the engineer, client and worker
 * as members; the owner is NOT a project member.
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
const ACME_TOWER = 'aaaa0003-0000-0000-0000-000000000001';

interface Project { id: string; name: string }

d('HTTP e2e — member-scoped project list', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('lets a worker (no project:read) see their assigned projects via /mine', async () => {
    const worker = await h.token(WORKER);
    // The org-wide list is forbidden to the worker…
    expect((await h.call('/projects', { tok: worker, org: ACME })).status).toBe(403);
    // …but /mine returns exactly the project they are a member of.
    const mine = await json<Project[]>(await h.call('/projects/mine', { tok: worker, org: ACME }));
    expect(mine.map((p) => p.id)).toEqual([ACME_TOWER]);
  });

  it('scopes /mine to membership even for a user who can see the whole org', async () => {
    const owner = await h.token(OWNER);
    // Owner has project:read → the org-wide list includes Acme Tower A…
    const all = await json<Project[]>(await h.call('/projects', { tok: owner, org: ACME }));
    expect(all.some((p) => p.id === ACME_TOWER)).toBe(true);
    // …but the owner is not a project member, so /mine is empty.
    const mine = await json<Project[]>(await h.call('/projects/mine', { tok: owner, org: ACME }));
    expect(mine).toHaveLength(0);
  });

  it('does not surface a project the caller was not added to', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER); // member of Acme Tower A, has project:read

    // Engineer initially sees only Acme Tower A in /mine.
    const before = await json<Project[]>(await h.call('/projects/mine', { tok: engineer, org: ACME }));
    expect(before.map((p) => p.id)).toEqual([ACME_TOWER]);

    // Owner creates a second project; the engineer is not added to it.
    const created = await json<Project>(
      await h.call('/projects', { tok: owner, org: ACME, method: 'POST', body: { name: 'Acme Annexe B' } }),
    );
    // The new project is NOT in the engineer's /mine (they are not a member).
    const after = await json<Project[]>(await h.call('/projects/mine', { tok: engineer, org: ACME }));
    expect(after.some((p) => p.id === created.id)).toBe(false);
    expect(after.map((p) => p.id)).toEqual([ACME_TOWER]);
  });

  it('is tenant-isolated', async () => {
    const g = await h.token(GLOBEX_OWNER);
    const mine = await json<Project[]>(await h.call('/projects/mine', { tok: g, org: GLOBEX }));
    expect(mine.every((p) => p.id !== ACME_TOWER)).toBe(true);
  });
});
