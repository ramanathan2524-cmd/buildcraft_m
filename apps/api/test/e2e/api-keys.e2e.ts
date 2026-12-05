/**
 * HTTP e2e for scoped API keys (phase 7). Against a real database through the
 * restricted runtime role:
 *   • apikey:manage gates minting (a SiteEngineer without it is refused);
 *   • minting returns a raw secret once, bound to the org with a fixed scope;
 *   • the secret authenticates as a bearer token with NO X-Org-Id and NO
 *     session: a request WITHIN scope (project:read) succeeds, one OUTSIDE
 *     scope (project:create) is 403;
 *   • a key may not be minted with a key-management scope (no escalation);
 *   • revoking makes the secret stop authenticating (401); a garbage key is 401;
 *   • an IP allowlist (0060) rejects a key used from outside its CIDRs, and a
 *     malformed CIDR is refused at mint time.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';

interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  secret?: string;
}

d('HTTP e2e — scoped API keys', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('mints, authenticates within scope, enforces scope, and revokes', async () => {
    const owner = await h.token(OWNER);

    // apikey:manage gates minting — an engineer cannot.
    expect(
      (await h.call('/api-keys', {
        tok: await h.token(ENGINEER), org: ACME, method: 'POST',
        body: { name: 'ci', scopes: ['project:read'] },
      })).status,
    ).toBe(403);

    // A key may not carry a key-management scope.
    expect(
      (await h.call('/api-keys', {
        tok: owner, org: ACME, method: 'POST',
        body: { name: 'bad', scopes: ['apikey:manage'] },
      })).status,
    ).toBe(400);

    // Mint a read-only key; the secret is returned exactly once.
    const created = await json<KeyRow>(await h.call('/api-keys', {
      tok: owner, org: ACME, method: 'POST',
      body: { name: 'reporting', scopes: ['project:read'] },
    }));
    expect(created.secret).toMatch(/^bck_live_/);
    expect(created.scopes).toEqual(['project:read']);
    const secret = created.secret!;

    // The secret authenticates with NO session and NO X-Org-Id: in-scope read works.
    const readRes = await h.call('/projects', { tok: secret });
    expect(readRes.status).toBe(200);

    // Out-of-scope action is refused by the permission guard.
    expect(
      (await h.call('/projects', { tok: secret, method: 'POST', body: { name: 'X', code: 'X1' } })).status,
    ).toBe(403);

    // A garbage key is rejected.
    expect((await h.call('/projects', { tok: 'bck_live_deadbeef' })).status).toBe(401);

    // It shows up in the listing (without the secret).
    const list = await json<KeyRow[]>(await h.call('/api-keys', { tok: owner, org: ACME }));
    const mine = list.find((k) => k.id === created.id)!;
    expect(mine).toBeTruthy();
    expect(mine.secret).toBeUndefined();

    // Revoking stops the secret authenticating.
    expect((await h.call(`/api-keys/${created.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await h.call('/projects', { tok: secret })).status).toBe(401);
  });

  it('enforces a per-minute rate limit with standard headers', async () => {
    const owner = await h.token(OWNER);

    const created = await json<KeyRow>(await h.call('/api-keys', {
      tok: owner, org: ACME, method: 'POST',
      body: { name: 'throttled', scopes: ['project:read'], rateLimitPerMin: 2 },
    }));
    const secret = created.secret!;

    // First request within budget: 200 with rate-limit headers.
    const r1 = await h.call('/projects', { tok: secret });
    expect(r1.status).toBe(200);
    expect(r1.headers.get('x-ratelimit-limit')).toBe('2');
    expect(r1.headers.get('x-ratelimit-remaining')).toBe('1');

    // Second reaches the budget.
    const r2 = await h.call('/projects', { tok: secret });
    expect(r2.status).toBe(200);
    expect(r2.headers.get('x-ratelimit-remaining')).toBe('0');

    // Third exceeds it: 429 with Retry-After.
    const r3 = await h.call('/projects', { tok: secret });
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get('retry-after'))).toBeGreaterThan(0);

    // The usage shows up in the listing for the current window.
    const list = await json<Array<KeyRow & { used_this_min: number }>>(await h.call('/api-keys', { tok: owner, org: ACME }));
    const mine = list.find((k) => k.id === created.id)!;
    expect(mine.used_this_min).toBeGreaterThanOrEqual(3);
  });

  it('enforces an IP allowlist and validates CIDRs at mint time', async () => {
    const owner = await h.token(OWNER);

    // A malformed CIDR is rejected at creation.
    expect((await h.call('/api-keys', {
      tok: owner, org: ACME, method: 'POST',
      body: { name: 'bad-cidr', scopes: ['project:read'], allowedCidrs: ['not-an-ip'] },
    })).status).toBe(400);

    // A key pinned to a network that excludes the test client (localhost) is
    // refused when presented — 401 at the auth guard, before scope checks.
    const pinned = await json<KeyRow>(await h.call('/api-keys', {
      tok: owner, org: ACME, method: 'POST',
      body: { name: 'pinned', scopes: ['project:read'], allowedCidrs: ['198.51.100.0/24'] },
    }));
    expect((await h.call('/projects', { tok: pinned.secret! })).status).toBe(401);
  });
});
