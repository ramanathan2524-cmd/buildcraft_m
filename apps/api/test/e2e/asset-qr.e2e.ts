/**
 * HTTP e2e for QR asset tags (phase 7). Against a real database through the
 * restricted runtime role:
 *   • asset:manage gates mint & revoke (a SiteEngineer with asset:read/defect
 *     but not asset:manage is refused);
 *   • minting returns a raw token once; the PUBLIC scan endpoint needs NO
 *     session/org — a valid token returns a safe, read-only status view (tag,
 *     coverage, open-defect count) and leaks no internal id/org/token field;
 *   • an invalid token is 404; revoking makes the tag stop resolving (404);
 *     minting again rotates the token (the old one stops working).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Asset { id: string }

d('HTTP e2e — QR asset tags', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('mints, scans publicly, rotates and revokes', async () => {
    const owner = await h.token(OWNER);

    const asset = await json<Asset>(await h.call('/assets', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, name: 'QR chiller', category: 'hvac', warrantyStart: '2026-01-01', warrantyEnd: '2027-01-01' },
    }));

    // asset:manage gates minting — an engineer cannot.
    expect((await h.call(`/assets/${asset.id}/qr`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);

    const { token } = await json<{ token: string }>(await h.call(`/assets/${asset.id}/qr`, { tok: owner, org: ACME, method: 'POST' }));
    expect(token).toBeTruthy();

    // An invalid token is 404.
    expect((await h.call('/public/assets/not-a-real-token')).status).toBe(404);

    // The public scan needs no session and returns a safe projection.
    const scanRes = await h.call(`/public/assets/${token}`);
    expect(scanRes.status).toBe(200);
    const view = (await scanRes.json()).data as Record<string, unknown>;
    expect(view.tag).toMatch(/^ASSET-/);
    expect(view.name).toBe('QR chiller');
    expect(view.within_warranty_now).toBe(true);
    expect(typeof view.open_defect_count).toBe('number');
    // The org branding block is attached (defaulted until the org configures it).
    const branding = view.branding as Record<string, unknown>;
    expect(branding).toBeTruthy();
    expect(typeof branding.brandColor).toBe('string');
    expect(['#000000', '#ffffff']).toContain(branding.textColor);
    // No internal identifiers leak.
    for (const leaky of ['id', 'org_id', 'created_by', 'qr_token_hash', 'version', 'project_id']) {
      expect(view[leaky]).toBeUndefined();
    }

    // Rotating issues a new token and invalidates the old one.
    const rotated = await json<{ token: string }>(await h.call(`/assets/${asset.id}/qr`, { tok: owner, org: ACME, method: 'POST' }));
    expect(rotated.token).not.toBe(token);
    expect((await h.call(`/public/assets/${token}`)).status).toBe(404);
    expect((await h.call(`/public/assets/${rotated.token}`)).status).toBe(200);

    // Revoking stops the tag resolving.
    expect((await h.call(`/assets/${asset.id}/qr`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await h.call(`/public/assets/${rotated.token}`)).status).toBe(404);
  });
});
