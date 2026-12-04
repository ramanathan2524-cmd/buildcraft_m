/**
 * HTTP e2e for the security guard chain (token → tenant → permission), the
 * cross-cutting contract every endpoint relies on. This COMPLEMENTS
 * auth-flow.e2e.ts (which covers the happy path: public health, unauthenticated
 * 401, garbage-token 401, list-own-orgs, non-member org denial, and the
 * site-engineer read-vs-create split). Here we pin the parts that file does not:
 *
 *   §15.1  a bearer header without the scheme is refused (401);
 *   §15.x  a VALID token is authentication, never authorization — a user with no
 *          memberships gets a usable session (lists zero orgs) but zero access;
 *   §15.17 the org claim is ALWAYS re-checked against an active DB membership, so
 *          a forged/cross-tenant claim is refused in BOTH directions (403);
 *          deny-by-default — no X-Org-Id, no membership, or no permission ⇒ 403,
 *          while the one permission a limited role DOES hold still works
 *          (per-permission, not all-or-nothing).
 *
 * `/organizations` is authenticated but NOT tenant-scoped (no X-Org-Id needed);
 * `/organizations/active` is tenant-scoped but not permission-gated; `/vendors`
 * is permission-gated (vendor:read); `/projects` needs project:read.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';      // ACME, all permissions
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';   // ACME, site-engineer perms (incl. vendor:read)
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';     // ACME, Client role: only project:read
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001'; // GLOBEX, all permissions
const STRANGER = 'ffffffff-0000-0000-0000-00000000f00d';    // valid token, no memberships anywhere

d('HTTP e2e — guard chain (complements auth-flow)', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  describe('authentication edge', () => {
    it('refuses a bearer header without the "Bearer " scheme (401)', async () => {
      const tok = await h.token(OWNER);
      expect((await h.call('/organizations', { headers: { authorization: tok } })).status).toBe(401);
    });
  });

  describe('a valid token is authentication, not authorization', () => {
    it('gives a valid-but-unknown user a usable session with zero access', async () => {
      const stranger = await h.token(STRANGER);
      // Non-tenant route authenticates, but the user belongs to no org.
      const mine = await h.call('/organizations', { tok: stranger });
      expect(mine.status).toBe(200);
      expect(((await mine.json()) as { data: unknown[] }).data).toHaveLength(0);
      // Any org-scoped, permissioned route is denied even with a correct org id.
      expect((await h.call('/vendors', { tok: stranger, org: ACME })).status).toBe(403);
    });
  });

  describe('tenant resolution — the org claim is re-checked (deny-by-default)', () => {
    it('refuses a permission-gated route when no X-Org-Id is sent (403, no active org)', async () => {
      expect((await h.call('/vendors', { tok: await h.token(OWNER) })).status).toBe(403);
    });

    it('refuses a forged / cross-tenant org claim in BOTH directions (403)', async () => {
      expect((await h.call('/vendors', { tok: await h.token(GLOBEX_OWNER), org: ACME })).status).toBe(403);
      expect((await h.call('/vendors', { tok: await h.token(OWNER), org: GLOBEX })).status).toBe(403);
    });

    it('re-checks membership even on a non-permissioned tenant route (/organizations/active)', async () => {
      expect((await h.call('/organizations/active', { tok: await h.token(OWNER), org: GLOBEX })).status).toBe(403);
      expect((await h.call('/organizations/active', { tok: await h.token(OWNER), org: ACME })).status).toBe(200);
    });
  });

  describe('permission enforcement is per-permission, not all-or-nothing', () => {
    it('allows a member WITH vendor:read but refuses one WITHOUT it — while their project:read still works', async () => {
      // Engineer holds vendor:read.
      expect((await h.call('/vendors', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(200);
      // Client role holds only project:read: vendor:read is missing (403) but projects read (200).
      expect((await h.call('/vendors', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
      expect((await h.call('/projects', { tok: await h.token(CLIENT), org: ACME })).status).toBe(200);
    });
  });
});
