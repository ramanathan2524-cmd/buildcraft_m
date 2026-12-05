/**
 * HTTP e2e for per-org custom branding (phase 7). Against a real database
 * through the restricted runtime role:
 *   • branding:read gates GET (Owner + SiteEngineer), branding:manage gates PUT
 *     (Owner only — a SiteEngineer can read but not change it; a Worker neither);
 *   • a PUT sets name/colour/support contacts, normalises the colour (#1F5FA8 →
 *     #1f5fa8) and returns the effective colour + a legible foreground;
 *   • an invalid colour/email/url is 400; an empty string clears a field;
 *   • branding is tenant-isolated (Globex sees its own, not Acme's).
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

interface Branding {
  displayName: string | null;
  brandColor: string | null;
  supportEmail: string | null;
  supportUrl: string | null;
  effectiveColor: string;
  textColor: string;
}

d('HTTP e2e — custom branding', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('gates the surface by permission', async () => {
    // A Worker holds neither branding permission.
    expect((await h.call('/branding', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    // A SiteEngineer may read but not manage.
    expect((await h.call('/branding', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(200);
    expect((await h.call('/branding', {
      tok: await h.token(ENGINEER), org: ACME, method: 'PUT', body: { displayName: 'Nope' },
    })).status).toBe(403);
  });

  it('stores, normalises and projects branding', async () => {
    const owner = await h.token(OWNER);

    // Defaults before anything is set: no stored colour, but an effective one.
    const before = await json<Branding>(await h.call('/branding', { tok: owner, org: ACME }));
    expect(before.brandColor).toBeNull();
    expect(before.effectiveColor).toMatch(/^#[0-9a-f]{6}$/);

    const set = await json<Branding>(await h.call('/branding', {
      tok: owner, org: ACME, method: 'PUT',
      body: { displayName: 'Acme Constructions', brandColor: '#FFFF00', supportEmail: 'help@acme.test', supportUrl: 'https://acme.test/support' },
    }));
    expect(set.displayName).toBe('Acme Constructions');
    expect(set.brandColor).toBe('#ffff00'); // normalised lowercase
    expect(set.effectiveColor).toBe('#ffff00');
    expect(set.textColor).toBe('#000000'); // black reads better on bright yellow
    expect(set.supportEmail).toBe('help@acme.test');

    // Persisted.
    expect((await json<Branding>(await h.call('/branding', { tok: owner, org: ACME }))).displayName).toBe('Acme Constructions');

    // Invalid values are rejected.
    for (const bad of [{ brandColor: 'red' }, { supportEmail: 'not-an-email' }, { supportUrl: 'ftp://x' }]) {
      expect((await h.call('/branding', { tok: owner, org: ACME, method: 'PUT', body: bad })).status).toBe(400);
    }

    // An empty string clears a field.
    const cleared = await json<Branding>(await h.call('/branding', {
      tok: owner, org: ACME, method: 'PUT', body: { supportEmail: '' },
    }));
    expect(cleared.supportEmail).toBeNull();
    expect(cleared.displayName).toBe('Acme Constructions'); // untouched
  });

  it('isolates branding between tenants', async () => {
    // Globex's own branding is independent of Acme's edits above.
    const globex = await json<Branding>(await h.call('/branding', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX }));
    expect(globex.displayName).not.toBe('Acme Constructions');
  });
});
