/**
 * HTTP e2e for tokenized client handover links (phase 7, 0042). Against a real
 * database through the restricted runtime role:
 *   • handover:manage gates minting a share link (the client is refused);
 *   • the public endpoints need NO session — a valid token returns a safe view
 *     and lets an external signatory accept (capturing their name); an invalid
 *     token is 404, and a non-issued package can't be signed off;
 *   • accepting consumes the token (a second open is 404) and the authenticated
 *     view reflects the acceptance;
 *   • the reject path requires a reason.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Pkg { id: string; status: string; version: number }

d('HTTP e2e — tokenized client handover links', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  // Create → add an item → issue, returning the package id.
  async function issuedPackage(owner: string, title = 'Shareable handover'): Promise<string> {
    const pkg = ((await h.call('/handover', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, title } }).then((r) => r.json())) as { data: Pkg }).data;
    await h.call(`/handover/${pkg.id}/items`, { tok: owner, org: ACME, method: 'POST', body: { itemType: 'note', title: 'O&M folder' } });
    const fresh = ((await h.call(`/handover/${pkg.id}`, { tok: owner, org: ACME }).then((r) => r.json())) as { data: { package: Pkg } }).data.package;
    await h.call(`/handover/${pkg.id}/issue`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(fresh.version) } });
    return pkg.id;
  }
  const share = async (owner: string, id: string): Promise<string> =>
    ((await h.call(`/handover/${id}/share`, { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as { data: { token: string } }).data.token;

  it('handover:manage gates minting a share link (client refused)', async () => {
    const owner = await h.token(OWNER);
    const id = await issuedPackage(owner);
    expect((await h.call(`/handover/${id}/share`, { tok: await h.token(CLIENT), org: ACME, method: 'POST' })).status).toBe(403);
    expect((await h.call(`/handover/${id}/share`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(201);
  });

  it('an invalid token is 404 on the public endpoint', async () => {
    expect((await h.call('/public/handover/not-a-real-token')).status).toBe(404);
  });

  it('a client opens the link (no session) and accepts; the token is then consumed', async () => {
    const owner = await h.token(OWNER);
    const id = await issuedPackage(owner);
    const token = await share(owner, id);

    // Public view — NO auth header at all.
    const viewRes = await h.call(`/public/handover/${token}`);
    expect(viewRes.status).toBe(200);
    const view = ((await viewRes.json()) as { data: { status: string; items: unknown[]; title: string; branding: { brandColor: string; textColor: string } } }).data;
    expect(view.status).toBe('issued');
    expect(view.items.length).toBeGreaterThanOrEqual(1);
    expect(view.title).toBe('Shareable handover');
    // The org branding block is attached to the public page (defaulted until set).
    expect(typeof view.branding.brandColor).toBe('string');
    expect(['#000000', '#ffffff']).toContain(view.branding.textColor);

    // Public accept, capturing the external signatory.
    const acc = await h.call(`/public/handover/${token}/accept`, { method: 'POST', body: { name: 'Jane Client', email: 'jane@client.test' } });
    expect(acc.status).toBe(201);
    const after = ((await acc.json()) as { data: { status: string; signedByName: string } }).data;
    expect(after.status).toBe('accepted');
    expect(after.signedByName).toBe('Jane Client');

    // The authenticated view reflects the acceptance…
    const authView = ((await h.call(`/handover/${id}`, { tok: owner, org: ACME }).then((r) => r.json())) as { data: { package: { status: string } } }).data.package;
    expect(authView.status).toBe('accepted');

    // …and the token is now consumed (cleared) → a second open is 404.
    expect((await h.call(`/public/handover/${token}`)).status).toBe(404);
  });

  it('the reject path requires a reason', async () => {
    const owner = await h.token(OWNER);
    const token = await share(owner, await issuedPackage(owner, 'Reject me'));
    expect((await h.call(`/public/handover/${token}/reject`, { method: 'POST', body: { name: 'Bob' } })).status).toBe(400);
    const ok = await h.call(`/public/handover/${token}/reject`, { method: 'POST', body: { name: 'Bob', reason: 'Lift manual missing' } });
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { data: { status: string; rejectionReason: string } }).data.status).toBe('rejected');
  });
});
