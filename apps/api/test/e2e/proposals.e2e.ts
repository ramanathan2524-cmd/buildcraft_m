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
// SiteEngineer: holds proposal:manage + estimate:create AND is a member of PROJECT.
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Proposal { id: string; number: string; status: string; version: number; subtotal: string; tax_amount: string; total: string; converted_estimate_id: string | null }
interface Converted { proposal: Proposal; estimateId: string; number: string }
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

  it('converts an accepted proposal into a project estimate, once', async () => {
    const eng = await h.token(ENGINEER);

    // ENGINEER authors, sends and accepts a proposal (holds proposal:manage).
    const p = await json<Proposal>(await h.call('/proposals', {
      tok: eng, org: ACME, method: 'POST',
      body: { title: 'Site works', taxPercent: 18, items: [
        { description: 'Excavation', quantity: 10, rate: 500 },
        { description: 'Shoring', quantity: 1, rate: 20000 },
      ] },
    }));
    const sent = await json<Proposal>(await h.call(`/proposals/${p.id}/send`, { tok: eng, org: ACME, method: 'POST', headers: ifm(p.version) }));
    const accepted = await json<Proposal>(await h.call(`/proposals/${p.id}/decide`, { tok: eng, org: ACME, method: 'POST', headers: ifm(sent.version), body: { decision: 'accept' } }));
    expect(accepted.status).toBe('accepted');

    // OWNER holds both permissions but is NOT a member of the target project → 403.
    expect((await h.call(`/proposals/${p.id}/convert`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST', headers: ifm(accepted.version), body: { projectId: PROJECT },
    })).status).toBe(403);

    // ENGINEER is a member → convert succeeds, minting a project-scoped estimate.
    const converted = await json<Converted>(await h.call(`/proposals/${p.id}/convert`, {
      tok: eng, org: ACME, method: 'POST', headers: ifm(accepted.version), body: { projectId: PROJECT },
    }));
    expect(converted.number).toMatch(/^EST-\d{4}$/);
    expect(converted.estimateId).toMatch(/^[0-9a-f-]{36}$/);
    expect(converted.proposal.converted_estimate_id).toBe(converted.estimateId);

    // The new estimate carries both lines, copied verbatim.
    const est = await json<{ estimate: { id: string }; items: { description: string }[] }>(
      await h.call(`/estimates/${converted.estimateId}`, { tok: eng, org: ACME }),
    );
    expect(est.items.map((i) => i.description).sort()).toEqual(['Excavation', 'Shoring']);

    // A second convert of the same proposal is refused (already converted).
    expect((await h.call(`/proposals/${p.id}/convert`, {
      tok: eng, org: ACME, method: 'POST', headers: ifm(converted.proposal.version), body: { projectId: PROJECT },
    })).status).toBe(400);

    // A proposal that was never accepted cannot be converted.
    const draft = await json<Proposal>(await h.call('/proposals', {
      tok: eng, org: ACME, method: 'POST', body: { title: 'Unaccepted', items: [{ description: 'x', quantity: 1, rate: 1 }] },
    }));
    expect((await h.call(`/proposals/${draft.id}/convert`, {
      tok: eng, org: ACME, method: 'POST', headers: ifm(draft.version), body: { projectId: PROJECT },
    })).status).toBe(400);
  });

  it('shares a sent proposal to a client who accepts it login-free', async () => {
    const owner = await h.token(OWNER);

    const p = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST',
      body: { title: 'Client portal quote', clientName: 'Zenith Co', taxPercent: 18, items: [{ description: 'All-in', quantity: 1, rate: 50000 }] },
    }));

    // A draft proposal can't be shared yet.
    expect((await h.call(`/proposals/${p.id}/share`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);

    const sent = await json<Proposal>(await h.call(`/proposals/${p.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(p.version) }));
    const { token } = await json<{ token: string }>(await h.call(`/proposals/${p.id}/share`, { tok: owner, org: ACME, method: 'POST' }));
    expect(sent.status).toBe('sent');
    expect(typeof token).toBe('string');

    // The PUBLIC view needs no session and leaks no internal column.
    const view = (await (await h.call(`/public/proposals/${token}`)).json()).data as Record<string, unknown>;
    expect(view.number).toBe(p.number);
    expect(view.total).toBe(59000);
    expect((view.items as unknown[]).length).toBe(1);
    for (const leaky of ['id', 'org_id', 'lead_id', 'created_by', 'decided_by', 'share_token_hash', 'version']) {
      expect(Object.keys(view)).not.toContain(leaky);
    }

    // The client accepts online (name captured); the proposal flips to accepted.
    const decided = (await (await h.call(`/public/proposals/${token}/decide`, {
      method: 'POST', body: { decision: 'accept', name: 'Sam Client', note: 'Approved' },
    })).json()).data as { status: string; decidedByName: string };
    expect(decided.status).toBe('accepted');
    expect(decided.decidedByName).toBe('Sam Client');

    // The staff view sees who decided online, and the proposal is now convertible.
    const staffView = await json<Detail>(await h.call(`/proposals/${p.id}`, { tok: owner, org: ACME }));
    expect(staffView.proposal.status).toBe('accepted');
    expect((staffView.proposal as unknown as { client_decided_name: string }).client_decided_name).toBe('Sam Client');

    // A second decision is refused (no longer sent); the link still views.
    expect((await h.call(`/public/proposals/${token}/decide`, { method: 'POST', body: { decision: 'reject', name: 'Sam Client' } })).status).toBe(400);
    expect((await h.call(`/public/proposals/${token}`)).status).toBe(200);

    // Revoking stops the link resolving; an invalid token is 404.
    expect((await h.call(`/proposals/${p.id}/share`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    expect((await h.call(`/public/proposals/${token}`)).status).toBe(404);
    expect((await h.call('/public/proposals/not-a-real-token')).status).toBe(404);
  });

  it('gates proposal sharing by permission', async () => {
    const owner = await h.token(OWNER);
    const p = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Gated', items: [{ description: 'x', quantity: 1, rate: 1 }] },
    }));
    await h.call(`/proposals/${p.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(p.version) });
    // A Worker holds no proposal:manage, so cannot mint a link.
    expect((await h.call(`/proposals/${p.id}/share`, { tok: await h.token(WORKER), org: ACME, method: 'POST' })).status).toBe(403);
  });

  it('pipeline analytics rolls up open/won value and the win rate', async () => {
    const owner = await h.token(OWNER);
    // A won proposal worth 5000.
    const won = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Won deal', items: [{ description: 'x', quantity: 1, rate: 5000 }] },
    }));
    const wonSent = await json<Proposal>(await h.call(`/proposals/${won.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(won.version) }));
    await h.call(`/proposals/${won.id}/decide`, { tok: owner, org: ACME, method: 'POST', headers: ifm(wonSent.version), body: { decision: 'accept' } });
    // An open (sent) proposal worth 3000.
    const open = await json<Proposal>(await h.call('/proposals', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Open deal', items: [{ description: 'y', quantity: 1, rate: 3000 }] },
    }));
    await h.call(`/proposals/${open.id}/send`, { tok: owner, org: ACME, method: 'POST', headers: ifm(open.version) });

    interface Analytics {
      total: number;
      byStatus: { draft: number; sent: number; accepted: number; rejected: number; withdrawn: number };
      openValue: number; wonValue: number; winRate: number | null; expiredOpen: number;
    }
    const res = await h.call('/proposals/analytics', { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = (await res.json() as { data: Analytics }).data;
    expect(a.byStatus.accepted).toBeGreaterThanOrEqual(1);
    expect(a.wonValue).toBeGreaterThanOrEqual(5000);
    expect(a.openValue).toBeGreaterThanOrEqual(3000);
    expect(a.winRate).not.toBeNull();

    // proposal:read gates it — a worker is refused.
    expect((await h.call('/proposals/analytics', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
  });

  it('isolates tenants', async () => {
    const p = await json<Proposal>(await h.call('/proposals', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { title: 'Acme only' } }));
    expect((await h.call(`/proposals/${p.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
