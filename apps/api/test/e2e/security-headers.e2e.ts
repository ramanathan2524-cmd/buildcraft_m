/**
 * HTTP e2e for the baseline security response headers (phase 9 hardening).
 * Every response — including an unauthenticated 401 — must carry the strict
 * header set and must not leak X-Powered-By.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

d('HTTP e2e — security headers', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  it('sets hardening headers on every response (even a 401)', async () => {
    const res = await h.call('/subscription'); // no token → 401, headers still apply
    expect(res.status).toBe(401);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('cross-origin-resource-policy')).toBe('same-site');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });
});
