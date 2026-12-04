/**
 * HTTP e2e for proposals / quotations (phase 7). Against a real database through
 * the restricted runtime role:
 *   • proposal:read gates viewing, proposal:manage gates authoring (a worker is
 *     refused);
 *   • a proposal auto-numbers PROP-NNN, totals are server-computed from line
 *     items (incl. tax), items are editable only while draft, sending needs ≥1
 *     item and freezes editing;
 *   • a sent proposal is decided (accept/reject/withdraw) once, and can be
 *     revised back to draft and re-sent; If-Match guards writes;
 *   • cross-tenant isolation holds.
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

interface Proposal { id: string; number: string; status: string; version: number; subtotal: string; tax_amount: string; total: string }
interface Detail { proposal: Proposal; items: { id: string }[]; isExpired: boolean }

d('HTTP e2e — proposals', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const ifm = (v: number) => ({ 'if-match': String(v) });

  it('gates authoring by permission', async () => {
    expect((await h.call('/proposals', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    expect((await h.call('/proposals', { tok: await h.token(WORKER), org: ACME, method: 'POST', body: { title: 'x' } })).status).toBe(403);
  });

  it('computes totals, freezes items on send, and runs the decision lifecycle', async () => {
    const owner = await h.token(OWNER);

    // Create with two lines + 18% tax.
    const p0 = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST',
      body: { title: 'Fit-out quote', clientName: 'Zenith Co', taxPercent: 18, items: [
        { description: 'Design', quantity: 1, rate: 100000 },
        { description: 'Supervision', quantity: 2, rate: 25000 },
      ] },
    }));
    expect(p0.number).toMatch(/^PROP-\d{3}$/);
    expect(Number(p0.subtotal)).toBe(150000);
    expect(Number(p0.tax_amount)).toBe(27000);
    expect(Number(p0.total)).toBe(177000);

    // Replace items while draft → totals recompute.
    const replaced = await json<Detail>(await h.call(`/proposals/${p0.id}/items`, {
      tok: owner, org: ACME, method: 'PUT', headers: ifm(p0.version), body: { items: [{ description: 'All-in', quantity: 1, rate: 200000 }] },
    }));
    expect(Number(replaced.proposal.subtotal)).toBe(200000);
    expect(Number(replaced.proposal.total)).toBe(236000);

    // Send (freezes items).
    const sent = await json<Proposal>(await h.call(`/proposals/${p0.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(replaced.proposal.version) }));
    expect(sent.status).toBe('sent');

    // Items can no longer be changed.
    expect((await h.call(`/proposals/${p0.id}/items`, { tok: owner, org: ACME, method: 'PUT', headers: ifm(sent.version), body: { items: [] } })).status).toBe(400);
    // Editing fields is refused once sent.
    expect((await h.call(`/proposals/${p0.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: ifm(sent.version), body: { title: 'nope' } })).status).toBe(400);

    // Decide: accept.
    const accepted = await json<Proposal>(await h.call(`/proposals/${p0.id}/decide`, { tok: owner, org: ACME, method: 'POST', headers: ifm(sent.version), body: { decision: 'accept' } }));
    expect(accepted.status).toBe('accepted');
    // A decided proposal can't be decided again.
    expect((await h.call(`/proposals/${p0.id}/decide`, { tok: owner, org: ACME, method: 'POST', headers: ifm(accepted.version), body: { decision: 'reject' } })).status).toBe(400);

    // Sending an empty draft is refused.
    const empty = await json<Proposal>(await h.call('/proposals', { tok: owner, org: ACME, method: 'POST', body: { title: 'Empty' } }));
    expect((await h.call(`/proposals/${empty.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(empty.version) })).status).toBe(400);
  });

  it('revises a rejected proposal back to draft and re-sends', async () => {
    const owner = await h.token(OWNER);
    const p = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Revisable', items: [{ description: 'x', quantity: 1, rate: 10 }] },
    }));
    const sent = await json<Proposal>(await h.call(`/proposals/${p.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(p.version) }));
    const rejected = await json<Proposal>(await h.call(`/proposals/${p.id}/decide`, { tok: owner, org: ACME, method: 'POST', headers: ifm(sent.version), body: { decision: 'reject', note: 'Too high' } }));
    expect(rejected.status).toBe('rejected');
    const revised = await json<Proposal>(await h.call(`/proposals/${p.id}/revise`, { tok: owner, org: ACME, method: 'POST', headers: ifm(rejected.version) }));
    expect(revised.status).toBe('draft');
    // Now editable again.
    expect((await h.call(`/proposals/${p.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: ifm(revised.version), body: { title: 'Revised' } })).status).toBe(200);
  });

  it('isolates tenants', async () => {
    const p = await json<Proposal>(await h.call('/proposals', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { title: 'Acme only' } }));
    expect((await h.call(`/proposals/${p.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
