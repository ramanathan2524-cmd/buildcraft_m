/**
 * HTTP e2e for configurable custom forms (phase 7). Against a real database
 * through the restricted runtime role:
 *   • form:manage gates authoring (a Worker with form:submit cannot create);
 *   • a draft template does not accept submissions; publishing freezes the
 *     schema and opens submissions; a published template can't be edited;
 *   • a submission is validated against the schema (required / type / options),
 *     valid data is accepted and numeric strings coerced;
 *   • archiving stops new submissions; cross-tenant isolation (404).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Template { id: string; code: string; status: string; version: number }
interface Submission { id: string; data: Record<string, unknown> }

d('HTTP e2e — custom forms', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('authors, publishes, validates submissions and archives', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    const fields = [
      { key: 'site', label: 'Site', type: 'text', required: true, max: 40 },
      { key: 'score', label: 'Score', type: 'number', min: 0, max: 10 },
      { key: 'zone', label: 'Zone', type: 'select', options: ['A', 'B'] },
    ];

    // form:manage gates authoring — a Worker (submit only) cannot create.
    expect((await h.call('/form-templates', { tok: worker, org: ACME, method: 'POST', body: { title: 'x', fields } })).status).toBe(403);

    const tpl = await json<Template>(await h.call('/form-templates', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Site inspection', fields },
    }));
    expect(tpl.code).toMatch(/^FORM-/);
    expect(tpl.status).toBe('draft');

    // A draft template does not accept submissions.
    expect((await h.call(`/form-templates/${tpl.id}/submissions`, {
      tok: worker, org: ACME, method: 'POST', body: { data: { site: 'Tower A' } },
    })).status).toBe(400);

    // Publish (If-Match).
    const published = await json<Template>(await h.call(`/form-templates/${tpl.id}/publish`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(tpl.version) },
    }));
    expect(published.status).toBe('published');

    // A published template can't be edited.
    expect((await h.call(`/form-templates/${tpl.id}`, {
      tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(published.version) }, body: { title: 'nope' },
    })).status).toBe(400);

    // Invalid submission (missing required, bad option, out-of-range) → 400.
    expect((await h.call(`/form-templates/${tpl.id}/submissions`, {
      tok: worker, org: ACME, method: 'POST', body: { data: { score: 99, zone: 'Z' } },
    })).status).toBe(400);

    // Valid submission → created, numeric string coerced.
    const sub = await json<Submission>(await h.call(`/form-templates/${tpl.id}/submissions`, {
      tok: worker, org: ACME, method: 'POST', body: { data: { site: 'Tower A', score: '8', zone: 'A' } },
    }));
    expect(sub.data.score).toBe(8);

    const subs = await json<Submission[]>(await h.call(`/form-templates/${tpl.id}/submissions`, { tok: owner, org: ACME }));
    expect(subs.some((s) => s.id === sub.id)).toBe(true);

    // Archiving stops new submissions.
    const archived = await json<Template>(await h.call(`/form-templates/${tpl.id}/archive`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(published.version) },
    }));
    expect(archived.status).toBe('archived');
    expect((await h.call(`/form-templates/${tpl.id}/submissions`, {
      tok: worker, org: ACME, method: 'POST', body: { data: { site: 'Tower A' } },
    })).status).toBe(400);

    // Cross-tenant: Globex's owner can't see Acme's template.
    expect((await h.call(`/form-templates/${tpl.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
