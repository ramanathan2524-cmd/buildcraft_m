/**
 * HTTP e2e for support tickets (phase 7). Against a real database through the
 * restricted runtime role:
 *   • ticket:read/create/comment gate the member surface, ticket:manage gates
 *     triage (a worker can raise & comment but not drive the ticket);
 *   • a ticket auto-numbers TKT-NNN and walks open → in_progress → resolved →
 *     closed, resolving refused without a resolution note, illegal jumps 400;
 *   • threaded comments: an agent's internal note is invisible to the requester
 *     but visible to the agent, and an agent's public reply stamps first_response;
 *   • If-Match guards triage; cross-tenant isolation holds.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Sla {
  responseHours: number;
  resolutionHours: number;
  responded: boolean; resolved: boolean;
  responseBreached: boolean; resolutionBreached: boolean;
  responseRemainingMs: number | null; resolutionRemainingMs: number | null;
  resolutionDueAt: string | null; pausedMs: number;
}
interface Ticket { id: string; number: string; status: string; version: number; first_response_at: string | null; assignee_id: string | null; sla: Sla }
interface Comment { id: string; internal: boolean; body: string }
interface Detail { ticket: Ticket; comments: Comment[] }

d('HTTP e2e — support tickets', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('gates the surface by permission', async () => {
    // Client has no ticket permissions in this (internal) slice.
    expect((await h.call('/support-tickets', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
    // A worker can raise, but cannot triage.
    const raised = await h.call('/support-tickets', {
      tok: await h.token(WORKER), org: ACME, method: 'POST', body: { subject: 'Scanner down', body: 'The site scanner will not boot.' },
    });
    expect([200, 201]).toContain(raised.status);
    const t = (await json<Ticket>(raised));
    const patch = await h.call(`/support-tickets/${t.id}`, {
      tok: await h.token(WORKER), org: ACME, method: 'PATCH', headers: { 'if-match': String(t.version) }, body: { status: 'in_progress' },
    });
    expect(patch.status).toBe(403);
  });

  it('runs the lifecycle, enforces the state machine, and splits internal notes', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    const worker = await h.token(WORKER);

    // Worker raises a ticket.
    const t0 = await json<Ticket>(
      await h.call('/support-tickets', { tok: worker, org: ACME, method: 'POST', body: { subject: 'VPN access', body: 'Cannot reach the drawing server.', priority: 'high' } }),
    );
    expect(t0.number).toMatch(/^TKT-\d{3}$/);
    expect(t0.status).toBe('open');

    // Illegal jump open → resolved is refused.
    expect((await h.call(`/support-tickets/${t0.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(t0.version) }, body: { status: 'resolved', resolution: 'x' },
    })).status).toBe(400);

    // Agent triages: assign + move to in_progress.
    const t1 = await json<Ticket>(await h.call(`/support-tickets/${t0.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(t0.version) }, body: { status: 'in_progress', assigneeId: ENGINEER },
    }));
    expect(t1.status).toBe('in_progress');
    expect(t1.assignee_id).toBe(ENGINEER);

    // Stale If-Match is refused.
    expect((await h.call(`/support-tickets/${t0.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(t0.version) }, body: { priority: 'urgent' },
    })).status).toBe(409);

    // Agent posts an internal note + a public reply (the public reply stamps first_response).
    expect([200, 201]).toContain((await h.call(`/support-tickets/${t0.id}/comments`, {
      tok: engineer, org: ACME, method: 'POST', body: { body: 'Internal: suspect a stale cert.', internal: true },
    })).status);
    expect([200, 201]).toContain((await h.call(`/support-tickets/${t0.id}/comments`, {
      tok: engineer, org: ACME, method: 'POST', body: { body: 'Looking into it — try again in 10 min.' },
    })).status);

    // A worker cannot post an internal note.
    expect((await h.call(`/support-tickets/${t0.id}/comments`, {
      tok: worker, org: ACME, method: 'POST', body: { body: 'sneaky', internal: true },
    })).status).toBe(403);
    // but can reply publicly.
    expect([200, 201]).toContain((await h.call(`/support-tickets/${t0.id}/comments`, {
      tok: worker, org: ACME, method: 'POST', body: { body: 'Still failing.' },
    })).status);

    // The requester (worker) sees only public comments; the agent sees the internal note too.
    const workerView = await json<Detail>(await h.call(`/support-tickets/${t0.id}`, { tok: worker, org: ACME }));
    expect(workerView.comments.some((c) => c.internal)).toBe(false);
    expect(workerView.comments).toHaveLength(2); // two public replies
    expect(workerView.ticket.first_response_at).not.toBeNull();

    const agentView = await json<Detail>(await h.call(`/support-tickets/${t0.id}`, { tok: engineer, org: ACME }));
    expect(agentView.comments.some((c) => c.internal)).toBe(true);
    expect(agentView.comments).toHaveLength(3);

    // Resolve requires a resolution note…
    const cur = agentView.ticket;
    expect((await h.call(`/support-tickets/${t0.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(cur.version) }, body: { status: 'resolved' },
    })).status).toBe(400);
    // …then succeeds, and closes.
    const resolved = await json<Ticket>(await h.call(`/support-tickets/${t0.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(cur.version) }, body: { status: 'resolved', resolution: 'Renewed the server certificate.' },
    }));
    expect(resolved.status).toBe('resolved');
    const closed = await json<Ticket>(await h.call(`/support-tickets/${t0.id}`, {
      tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(resolved.version) }, body: { status: 'closed' },
    }));
    expect(closed.status).toBe('closed');
  });

  it('computes first-response/resolution SLA timers from priority', async () => {
    const worker = await h.token(WORKER);
    const engineer = await h.token(ENGINEER);

    // An urgent ticket: response window 1h, resolution 8h; freshly raised, so
    // neither milestone has happened and nothing is breached yet.
    const t = await json<Ticket>(
      await h.call('/support-tickets', { tok: worker, org: ACME, method: 'POST', body: { subject: 'Prod down', body: 'Site is 500ing.', priority: 'urgent' } }),
    );
    expect(t.sla.responseHours).toBe(1);
    expect(t.sla.resolutionHours).toBe(8);
    expect(t.sla.responded).toBe(false);
    expect(t.sla.responseBreached).toBe(false);
    expect(t.sla.responseRemainingMs).toBeGreaterThan(0);

    // An agent's public reply stamps the first response; the SLA now reads as met.
    expect([200, 201]).toContain((await h.call(`/support-tickets/${t.id}/comments`, {
      tok: engineer, org: ACME, method: 'POST', body: { body: 'On it.' },
    })).status);
    const after = await json<Detail>(await h.call(`/support-tickets/${t.id}`, { tok: engineer, org: ACME }));
    expect(after.ticket.sla.responded).toBe(true);
    expect(after.ticket.sla.responseBreached).toBe(false);
  });

  it('pauses the resolution clock while waiting on the requester', async () => {
    const worker = await h.token(WORKER);
    const engineer = await h.token(ENGINEER);

    // Raise a ticket and note its resolution due-time before any waiting.
    const t0 = await json<Ticket>(
      await h.call('/support-tickets', { tok: worker, org: ACME, method: 'POST', body: { subject: 'Awaiting info', body: 'Need the asset tag from the requester.', priority: 'medium' } }),
    );
    expect(t0.sla.pausedMs).toBe(0);
    const baselineDue = Date.parse(t0.sla.resolutionDueAt!);

    const patch = (id: string, version: number, body: Record<string, unknown>) =>
      h.call(`/support-tickets/${id}`, { tok: engineer, org: ACME, method: 'PATCH', headers: { 'if-match': String(version) }, body });

    // Triage into progress, then park it on the requester (waiting).
    const t1 = await json<Ticket>(await patch(t0.id, t0.version, { status: 'in_progress', assigneeId: ENGINEER }));
    const t2 = await json<Ticket>(await patch(t1.id, t1.version, { status: 'waiting' }));
    expect(t2.status).toBe('waiting');
    // While waiting the clock is paused: pausedMs is reported and the due-time
    // never moves earlier than the pre-waiting baseline.
    expect(t2.sla.pausedMs).toBeGreaterThanOrEqual(0);
    expect(Date.parse(t2.sla.resolutionDueAt!)).toBeGreaterThanOrEqual(baselineDue);

    // Leaving waiting banks the segment; the due-time stays pushed out.
    const t3 = await json<Ticket>(await patch(t2.id, t2.version, { status: 'in_progress' }));
    expect(t3.status).toBe('in_progress');
    expect(t3.sla.pausedMs).toBeGreaterThanOrEqual(t2.sla.pausedMs);
    expect(Date.parse(t3.sla.resolutionDueAt!)).toBeGreaterThanOrEqual(baselineDue);
  });

  it('configures per-org SLA windows and re-times tickets', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    // ticket:manage gates the SLA surface — a Worker is refused.
    expect((await h.call('/support-tickets/sla', { tok: worker, org: ACME })).status).toBe(403);
    expect((await h.call('/support-tickets/sla', {
      tok: worker, org: ACME, method: 'PUT', body: { urgentResponseHours: 3 },
    })).status).toBe(403);

    // The Owner reads the effective policy — defaults until configured.
    interface Policy { urgent: { responseHours: number; resolutionHours: number } }
    interface Settings { policy: Policy; defaults: Policy; escalationHours: number | null }
    const before = await json<Settings>(await h.call('/support-tickets/sla', { tok: owner, org: ACME }));
    expect(before.defaults.urgent.responseHours).toBe(1);
    expect(before.escalationHours).toBeNull(); // escalation off by default

    // Configure an escalation grace, then disable it with 0.
    await h.call('/support-tickets/sla', { tok: owner, org: ACME, method: 'PUT', body: { escalationHours: 6 } });
    expect((await json<Settings>(await h.call('/support-tickets/sla', { tok: owner, org: ACME }))).escalationHours).toBe(6);
    await h.call('/support-tickets/sla', { tok: owner, org: ACME, method: 'PUT', body: { escalationHours: 0 } });
    expect((await json<Settings>(await h.call('/support-tickets/sla', { tok: owner, org: ACME }))).escalationHours).toBeNull();

    // A partial PUT changes one window and leaves the rest.
    const after = await json<Policy>(await h.call('/support-tickets/sla', {
      tok: owner, org: ACME, method: 'PUT', body: { urgentResponseHours: 2 },
    }));
    expect(after.urgent.responseHours).toBe(2);
    expect(after.urgent.resolutionHours).toBe(8); // unchanged default

    // An out-of-bounds value is rejected.
    expect((await h.call('/support-tickets/sla', {
      tok: owner, org: ACME, method: 'PUT', body: { urgentResponseHours: 0 },
    })).status).toBe(400);

    // A ticket raised now reflects the configured window in its computed SLA.
    const t = await json<Ticket>(
      await h.call('/support-tickets', { tok: worker, org: ACME, method: 'POST', body: { subject: 'Conf', body: 'reflects policy', priority: 'urgent' } }),
    );
    expect(t.sla.responseHours).toBe(2);
  });

  it('rolls up help-desk analytics, gated by ticket:manage', async () => {
    const owner = await h.token(OWNER);

    // Seed a couple of tickets so the roll-up has something to count.
    await h.call('/support-tickets', { tok: owner, org: ACME, method: 'POST', body: { subject: 'Printer down', body: 'The floor printer is offline', priority: 'urgent', category: 'incident' } });
    await h.call('/support-tickets', { tok: owner, org: ACME, method: 'POST', body: { subject: 'How do I export?', body: 'Need a CSV export of RFIs', priority: 'low', category: 'question' } });

    const a = await json<{
      total: number; open: number; unanswered: number;
      byStatus: { status: string; count: number }[];
      byPriority: { priority: string; count: number }[];
      byCategory: { category: string; count: number }[];
      sla: { responseBreached: number; resolutionBreached: number; responseBreachRate: number | null };
      avgFirstResponseHours: number | null; avgResolutionHours: number | null;
    }>(await h.call('/support-tickets/analytics', { tok: owner, org: ACME }));

    expect(a.total).toBeGreaterThanOrEqual(2);
    expect(a.open).toBeGreaterThanOrEqual(2);
    expect(a.unanswered).toBeGreaterThanOrEqual(2); // freshly raised, no first response
    expect(a.byPriority.find((p) => p.priority === 'urgent')!.count).toBeGreaterThanOrEqual(1);
    expect(a.byStatus.find((s) => s.status === 'open')!.count).toBeGreaterThanOrEqual(2);
    expect(a.sla.responseBreachRate).not.toBeNull();

    // A Worker has ticket:read/create/comment but NOT ticket:manage → 403.
    expect((await h.call('/support-tickets/analytics', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    // A Client has no help-desk access at all.
    expect((await h.call('/support-tickets/analytics', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('surfaces an at-risk SLA watchlist, gated by ticket:manage', async () => {
    const owner = await h.token(OWNER);

    // A fresh urgent ticket: response is due within the hour, inside the due-soon window.
    const fresh = await json<Ticket>(
      await h.call('/support-tickets', {
        tok: owner, org: ACME, method: 'POST',
        body: { subject: 'Watchlist urgent', body: 'Production is down right now', priority: 'urgent', category: 'incident' },
      }),
    );

    const w = await json<{
      items: { id: string; level: string; milestone: string; remainingMs: number; overdueMs: number }[];
      counts: { escalating: number; breached: number; dueSoon: number };
    }>(await h.call('/support-tickets/watchlist', { tok: owner, org: ACME }));

    const row = w.items.find((i) => i.id === fresh.id);
    expect(row).toBeTruthy();
    expect(row!.milestone).toBe('response'); // unanswered
    expect(['due_soon', 'breached', 'escalating']).toContain(row!.level);
    // The queue is ordered worst-first: no due_soon entry precedes a breached one.
    const ranks: Record<string, number> = { escalating: 3, breached: 2, due_soon: 1 };
    for (let k = 1; k < w.items.length; k++) {
      expect(ranks[w.items[k - 1].level]).toBeGreaterThanOrEqual(ranks[w.items[k].level]);
    }

    // ticket:manage gates it — Worker and Client are refused.
    expect((await h.call('/support-tickets/watchlist', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    expect((await h.call('/support-tickets/watchlist', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('isolates tenants', async () => {
    const t = await json<Ticket>(
      await h.call('/support-tickets', { tok: await h.token(OWNER), org: ACME, method: 'POST', body: { subject: 'Acme only', body: 'secret' } }),
    );
    // Globex's owner cannot read an Acme ticket by id.
    expect((await h.call(`/support-tickets/${t.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
