/**
 * HTTP end-to-end: full guard chain + RLS against a booted app, real JWTs via
 * JWKS, and Postgres as the restricted runtime role. Orchestrated by
 * scripts/validate-e2e.sh; skips itself if DATABASE_URL is unset.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const ACME_OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ACME_ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

d('HTTP e2e — auth, tenancy, permissions', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('health is public (200)', async () => {
    expect((await h.call('/health')).status).toBe(200);
  });

  it('rejects unauthenticated requests (401)', async () => {
    expect((await h.call('/organizations')).status).toBe(401);
  });

  it('rejects a forged/garbage token (401)', async () => {
    expect((await h.call('/organizations', { tok: 'not.a.jwt' })).status).toBe(401);
  });

  it('lists only the caller’s organizations', async () => {
    const res = await h.call('/organizations', { tok: await h.token(ACME_OWNER) });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { id: string }[] };
    expect(data.map((o) => o.id)).toEqual([ACME]);
  });

  it('denies selecting an org the caller is not a member of (403) [§15.2/§15.17]', async () => {
    const res = await h.call('/projects', { tok: await h.token(ACME_OWNER), org: GLOBEX });
    expect(res.status).toBe(403);
  });

  it('returns only the active org’s projects (RLS)', async () => {
    const res = await h.call('/projects', { tok: await h.token(ACME_OWNER), org: ACME });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { name: string }[] };
    expect(data).toHaveLength(1);
    expect(data[0].name).toBe('Acme Tower A');
  });

  it('site engineer may READ projects but NOT create (403) [§15.5/§15.6]', async () => {
    const tok = await h.token(ACME_ENGINEER);
    expect((await h.call('/projects', { tok, org: ACME })).status).toBe(200);
    const create = await h.call('/projects', {
      tok,
      org: ACME,
      method: 'POST',
      body: { name: 'Engineer should not create' },
    });
    expect(create.status).toBe(403);
  });

  it('owner may create a project, scoped to the tenant', async () => {
    const tok = await h.token(ACME_OWNER);
    const res = await h.call('/projects', {
      tok,
      org: ACME,
      method: 'POST',
      body: { name: 'New Acme Project', type: 'residential' },
    });
    expect([200, 201]).toContain(res.status);
    const { data } = (await res.json()) as { data: { name: string } };
    expect(data.name).toBe('New Acme Project');

    const globexTok = await h.token(GLOBEX_OWNER);
    const globexList = await h.call('/projects', { tok: globexTok, org: GLOBEX });
    const globexBody = (await globexList.json()) as { data: { name: string }[] };
    expect(globexBody.data.map((p) => p.name)).not.toContain('New Acme Project');
  });
});
