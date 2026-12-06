/**
 * HTTP e2e for CRM leads (phase 7). Against a real database through the
 * restricted runtime role:
 *   • lead:read gates viewing, lead:manage gates authoring (a worker/client are
 *     refused), and convert additionally needs project:create (a lead:manage
 *     SiteEngineer without it is refused; the Owner converts);
 *   • a lead auto-numbers LEAD-NNN and walks new → qualified → proposal, lost
 *     needs a reason, moving to won through update is refused, illegal jumps 400;
 *   • converting creates a project atomically, flips the lead to won pointing at
 *     it, and the lead can no longer be converted again;
 *   • the pipeline summary rolls up count/value/weighted per stage;
 *   • If-Match guards update; cross-tenant isolation holds.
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

interface Lead { id: string; number: string; stage: string; version: number; converted_project_id: string | null; next_follow_up_at: string | null }
interface FollowUp { lead: Lead; state: string }
interface Pipeline { stages: { stage: string; count: number; value: number; weighted: number }[]; totalValue: number; totalWeighted: number }

d('HTTP e2e — CRM leads', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const create = (tok: string, body: object) => h.call('/leads', { tok, org: ACME, method: 'POST', body });

  it('gates the surface by permission', async () => {
    expect((await h.call('/leads', { tok: await h.token(WORKER), org: ACME })).status).toBe(403); // worker: no lead:read
    expect((await create(await h.token(ENGINEER), { title: 'x' })).status).not.toBe(403); // engineer can manage
  });

  it('runs the pipeline, enforces the stage machine, and converts to a project', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);

    const lead = await json<Lead>(await create(owner, { title: 'Riverside Towers', estimatedValue: 1000000, source: 'tender' }));
    expect(lead.number).toMatch(/^LEAD-\d{3}$/);
    expect(lead.stage).toBe('new');

    // Illegal jump new → proposal.
    expect((await h.call(`/leads/${lead.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(lead.version) }, body: { stage: 'proposal' } })).status).toBe(400);
    // Cannot move to won via update.
    expect((await h.call(`/leads/${lead.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(lead.version) }, body: { stage: 'won' } })).status).toBe(400);

    // new → qualified → proposal.
    const q = await json<Lead>(await h.call(`/leads/${lead.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(lead.version) }, body: { stage: 'qualified' } }));
    const p = await json<Lead>(await h.call(`/leads/${lead.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(q.version) }, body: { stage: 'proposal' } }));
    expect(p.stage).toBe('proposal');

    // Stale If-Match.
    expect((await h.call(`/leads/${lead.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(lead.version) }, body: { notes: 'x' } })).status).toBe(409);

    // An activity can be logged.
    expect([200, 201]).toContain((await h.call(`/leads/${lead.id}/activities`, { tok: owner, org: ACME, method: 'POST', body: { kind: 'call', body: 'Spoke to the client; sending a proposal.' } })).status);

    // A SiteEngineer has lead:manage but NOT project:create → cannot convert.
    expect((await h.call(`/leads/${lead.id}/convert`, { tok: engineer, org: ACME, method: 'POST', body: {} })).status).toBe(403);

    // The Owner converts: a project is created and the lead is won pointing at it.
    const converted = await json<{ lead: Lead; projectId: string }>(
      await h.call(`/leads/${lead.id}/convert`, { tok: owner, org: ACME, method: 'POST', body: { type: 'commercial' } }),
    );
    expect(converted.lead.stage).toBe('won');
    expect(converted.lead.converted_project_id).toBe(converted.projectId);
    // The project is real.
    const projects = await json<{ id: string }[]>(await h.call('/projects', { tok: owner, org: ACME }));
    expect(projects.some((pr) => pr.id === converted.projectId)).toBe(true);
    // A won lead cannot be converted again.
    expect((await h.call(`/leads/${lead.id}/convert`, { tok: owner, org: ACME, method: 'POST', body: {} })).status).toBe(400);

    // Losing a lead needs a reason.
    const l2 = await json<Lead>(await create(owner, { title: 'Dead end', estimatedValue: 500 }));
    expect((await h.call(`/leads/${l2.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(l2.version) }, body: { stage: 'lost' } })).status).toBe(400);
    const lost = await json<Lead>(await h.call(`/leads/${l2.id}`, { tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(l2.version) }, body: { stage: 'lost', lostReason: 'Budget cut' } }));
    expect(lost.stage).toBe('lost');

    // Pipeline rolls up.
    const pipe = await json<Pipeline>(await h.call('/leads/pipeline', { tok: owner, org: ACME }));
    expect(pipe.stages.find((s) => s.stage === 'won')!.count).toBeGreaterThanOrEqual(1);
    expect(pipe.totalWeighted).toBeGreaterThanOrEqual(0);
  });

  it('schedules follow-ups and lists the due worklist', async () => {
    const owner = await h.token(OWNER);
    const ifm = (v: number) => ({ 'if-match': String(v) });
    const day = (offset: number) => { const d2 = new Date(); d2.setUTCDate(d2.getUTCDate() + offset); return d2.toISOString(); };

    const lead = await json<Lead>(await create(owner, { title: 'Follow me up', estimatedValue: 1000 }));

    // Schedule an overdue follow-up (yesterday).
    const withDue = await json<Lead>(await h.call(`/leads/${lead.id}/follow-up`, {
      tok: owner, org: ACME, method: 'PUT', headers: ifm(lead.version), body: { nextFollowUpAt: day(-1) },
    }));
    expect(withDue.next_follow_up_at).not.toBeNull();

    // It appears on the worklist as overdue, and in the due-only scope.
    const all = await json<FollowUp[]>(await h.call('/leads/follow-ups', { tok: owner, org: ACME }));
    const mine = all.find((f) => f.lead.id === lead.id);
    expect(mine?.state).toBe('overdue');
    const due = await json<FollowUp[]>(await h.call('/leads/follow-ups?scope=due', { tok: owner, org: ACME }));
    expect(due.some((f) => f.lead.id === lead.id)).toBe(true);

    // Reschedule to next week → still listed, but no longer in the due scope.
    const future = await json<Lead>(await h.call(`/leads/${lead.id}/follow-up`, {
      tok: owner, org: ACME, method: 'PUT', headers: ifm(withDue.version), body: { nextFollowUpAt: day(7) },
    }));
    const dueAfter = await json<FollowUp[]>(await h.call('/leads/follow-ups?scope=due', { tok: owner, org: ACME }));
    expect(dueAfter.some((f) => f.lead.id === lead.id)).toBe(false);
    const allAfter = await json<FollowUp[]>(await h.call('/leads/follow-ups', { tok: owner, org: ACME }));
    expect(allAfter.find((f) => f.lead.id === lead.id)?.state).toBe('upcoming');

    // Clearing the reminder drops it from the worklist.
    const cleared = await json<Lead>(await h.call(`/leads/${lead.id}/follow-up`, {
      tok: owner, org: ACME, method: 'PUT', headers: ifm(future.version), body: {},
    }));
    expect(cleared.next_follow_up_at).toBeNull();
    const allCleared = await json<FollowUp[]>(await h.call('/leads/follow-ups', { tok: owner, org: ACME }));
    expect(allCleared.some((f) => f.lead.id === lead.id)).toBe(false);

    // A closed (lost) lead cannot carry a follow-up.
    const lost = await json<Lead>(await h.call(`/leads/${lead.id}`, {
      tok: owner, org: ACME, method: 'PATCH', headers: ifm(cleared.version), body: { stage: 'lost', lostReason: 'No budget' },
    }));
    expect((await h.call(`/leads/${lead.id}/follow-up`, {
      tok: owner, org: ACME, method: 'PUT', headers: ifm(lost.version), body: { nextFollowUpAt: day(1) },
    })).status).toBe(400);
  });

  it('rolls up win/loss analytics and gates it by lead:read', async () => {
    const owner = await h.token(OWNER);

    // A won lead (via convert) and a lost lead with a reason both exist from the
    // earlier cases; add one more lost lead sharing that reason to make the tally
    // observable, plus a fresh open lead.
    const open = await json<Lead>(await create(owner, { title: 'Open opp', estimatedValue: 25000, source: 'website' }));
    expect(open.stage).toBe('new');
    const l = await json<Lead>(await create(owner, { title: 'Another dead end', estimatedValue: 700, source: 'cold' }));
    await json<Lead>(await h.call(`/leads/${l.id}`, {
      tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': String(l.version) }, body: { stage: 'lost', lostReason: 'Budget cut' },
    }));

    const a = await json<{
      total: number; won: number; lost: number; open: number; closed: number; winRate: number | null;
      wonValue: number; lostValue: number; avgWonValue: number | null;
      bySource: { source: string; count: number; won: number; lost: number; winRate: number | null }[];
      lostReasons: { reason: string; count: number }[];
    }>(await h.call('/leads/analytics', { tok: owner, org: ACME }));

    expect(a.won).toBeGreaterThanOrEqual(1);
    expect(a.lost).toBeGreaterThanOrEqual(2);
    expect(a.open).toBeGreaterThanOrEqual(1);
    expect(a.closed).toBe(a.won + a.lost);
    // A 'Budget cut' loss was recorded here and in the stage-machine case.
    const budgetCut = a.lostReasons.find((r) => r.reason === 'Budget cut');
    expect(budgetCut && budgetCut.count).toBeGreaterThanOrEqual(2);
    expect(a.bySource.some((s) => s.source === 'website')).toBe(true);

    // A worker lacks lead:read → 403.
    expect((await h.call('/leads/analytics', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
  });

  it('isolates tenants', async () => {
    const lead = await json<Lead>(await create(await h.token(OWNER), { title: 'Acme secret opp' }));
    expect((await h.call(`/leads/${lead.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
