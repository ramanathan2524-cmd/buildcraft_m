/**
 * HTTP e2e for the portfolio alerts sweep (phase 7). Against a real database
 * through the restricted runtime role:
 *   • portfolio:alerts gates the sweep; the engineer and client are refused;
 *   • a sweep notifies the members who can act — an asset with a warranty expiring
 *     inside the horizon and an overdue PPM schedule both raise alerts that land in
 *     the owner's feed (owner holds asset:manage + maintenance:plan);
 *   • the sweep is idempotent per day: running it twice leaves exactly ONE alert
 *     for the same subject (dedupe_key + on-conflict-do-nothing).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

const dateIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

interface Notification { type: string; payload: Record<string, unknown> }
interface Summary { subjects: { warrantyExpiring: number; schedulesOverdue: number; apiKeysExpiring: number; ticketsBreaching: number; ticketsEscalating: number; leadFollowUpsDue: number; budgetOverruns: number; rfisOverdue: number; submittalsOverdue: number; ncrsOverdue: number }; recipients: { financeManagers: number; rfiAnswerers: number; submittalReviewers: number; ncrManagers: number }; notificationsCreated: number }

d('HTTP e2e — portfolio alerts sweep', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const runAlerts = (tok: string) => h.call('/portfolio/alerts/run', { tok, org: ACME, method: 'POST' });
  const feed = async (tok: string): Promise<Notification[]> =>
    ((await (await h.call('/notifications', { tok, org: ACME })).json()) as { data: Notification[] }).data;

  it('portfolio:alerts gates the sweep (engineer & client refused)', async () => {
    expect((await runAlerts(await h.token(ENGINEER))).status).toBe(403);
    expect((await runAlerts(await h.token(CLIENT))).status).toBe(403);
    expect((await runAlerts(await h.token(OWNER))).status).toBe(201);
  });

  it('alerts the right people and is idempotent per day', async () => {
    const owner = await h.token(OWNER);

    // An asset whose warranty expires within the 90-day horizon.
    const asset = ((await h.call('/assets', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, name: 'Expiring chiller', category: 'hvac', warrantyStart: dateIn(-300), warrantyEnd: dateIn(30) },
    }).then((r) => r.json())) as { data: { id: string } }).data;
    // An overdue PPM schedule (due yesterday, not yet run).
    await h.call('/maintenance/schedules', {
      tok: owner, org: ACME, method: 'POST', body: { assetId: asset.id, title: 'Overdue service', frequencyDays: 365, firstDue: dateIn(-1) },
    });
    // An API key expiring within the horizon (the Owner holds apikey:manage).
    await h.call('/api-keys', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'expiring-ci', scopes: ['project:read'], expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() },
    });

    const first = ((await runAlerts(owner).then((r) => r.json())) as { data: Summary }).data;
    expect(first.subjects.warrantyExpiring).toBeGreaterThanOrEqual(1);
    expect(first.subjects.schedulesOverdue).toBeGreaterThanOrEqual(1);
    expect(first.subjects.apiKeysExpiring).toBeGreaterThanOrEqual(1);
    // The sweep also reports SLA-breaching tickets; the count is a number (a
    // fresh ticket can't breach since created_at can't be backdated via the API,
    // so the breach fan-out itself is proven in the unit test).
    expect(typeof first.subjects.ticketsBreaching).toBe('number');
    expect(typeof first.subjects.ticketsEscalating).toBe('number');
    // Likewise budget overruns: the count is reported and the finance:manage tier
    // is resolved (the owner holds it); the overrun fan-out is proven in the unit
    // test, since seeding a real overrun needs the full budget/expense-approval
    // chain with a second project member (maker-checker).
    expect(typeof first.subjects.budgetOverruns).toBe('number');
    expect(first.recipients.financeManagers).toBeGreaterThanOrEqual(1);
    expect(typeof first.subjects.rfisOverdue).toBe('number');
    expect(first.notificationsCreated).toBeGreaterThanOrEqual(2); // warranty + schedule, to the owner

    // The owner received the warranty alert for this very asset.
    const mine = (await feed(owner)).filter(
      (nn) => nn.type === 'asset.warranty_expiring' && nn.payload.assetId === asset.id,
    );
    expect(mine).toHaveLength(1);
    expect(Number(mine[0].payload.daysLeft)).toBeGreaterThan(0);

    // Re-running the same day does not duplicate this subject's alert: the feed
    // still holds exactly one (dedupe_key + on-conflict-do-nothing). (A count of
    // 0 new org-wide isn't asserted — other specs share the database.)
    await runAlerts(owner);
    const afterSecond = (await feed(owner)).filter(
      (nn) => nn.type === 'asset.warranty_expiring' && nn.payload.assetId === asset.id,
    );
    expect(afterSecond).toHaveLength(1); // still exactly one — deduped
  });

  it('nudges the owner when a lead follow-up is due', async () => {
    const owner = await h.token(OWNER);
    const yesterday = new Date(Date.now() - 86400000).toISOString();

    // A lead owned by the Owner with an overdue follow-up.
    const lead = ((await h.call('/leads', {
      tok: owner, org: ACME, method: 'POST', body: { title: 'Nudge me', ownerId: OWNER },
    }).then((r) => r.json())) as { data: { id: string; version: number } }).data;
    await h.call(`/leads/${lead.id}/follow-up`, {
      tok: owner, org: ACME, method: 'PUT', headers: { 'if-match': String(lead.version) }, body: { nextFollowUpAt: yesterday },
    });

    const summary = ((await runAlerts(owner).then((r) => r.json())) as { data: Summary }).data;
    expect(summary.subjects.leadFollowUpsDue).toBeGreaterThanOrEqual(1);

    const nudges = (await feed(owner)).filter(
      (nn) => nn.type === 'lead.followup_due' && nn.payload.leadId === lead.id,
    );
    expect(nudges).toHaveLength(1);
    expect(nudges[0].payload.number).toMatch(/^LEAD-\d{3}$/);

    // Idempotent per day — a second sweep leaves exactly one.
    await runAlerts(owner);
    const after = (await feed(owner)).filter(
      (nn) => nn.type === 'lead.followup_due' && nn.payload.leadId === lead.id,
    );
    expect(after).toHaveLength(1);
  });

  it('nudges the assignee of an overdue RFI', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    // The engineer (a project member) raises an RFI assigned to themselves,
    // with a response due yesterday → overdue. (The due date is back-datable
    // through the API, so this fan-out is provable end-to-end, unlike a ticket.)
    const rfi = ((await h.call('/rfis', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, subject: 'Overdue clash', question: 'Resolve C3', assigneeId: ENGINEER, dueDate: yesterday },
    }).then((r) => r.json())) as { data: { id: string; response: { state: string } } }).data;
    expect(rfi.response.state).toBe('overdue');

    const summary = ((await runAlerts(owner).then((r) => r.json())) as { data: Summary }).data;
    expect(summary.subjects.rfisOverdue).toBeGreaterThanOrEqual(1);

    // The assignee (engineer) received the nudge for this RFI.
    const nudges = (await feed(eng)).filter(
      (nn) => nn.type === 'rfi.response_overdue' && nn.payload.rfiId === rfi.id,
    );
    expect(nudges).toHaveLength(1);
    expect(Number(nudges[0].payload.daysOverdue)).toBeGreaterThanOrEqual(1);

    // Idempotent per day.
    await runAlerts(owner);
    const after = (await feed(eng)).filter(
      (nn) => nn.type === 'rfi.response_overdue' && nn.payload.rfiId === rfi.id,
    );
    expect(after).toHaveLength(1);
  });

  it('nudges the ball-in-court holder of an overdue submittal', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    // The engineer (a project member) raises a submittal on their own court with
    // a review-by date of yesterday → overdue. (required_by is back-datable
    // through the API, so this fan-out is provable end-to-end.)
    const sub = ((await h.call('/submittals', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title: 'Overdue rebar drawings', ballInCourt: ENGINEER, requiredBy: yesterday },
    }).then((r) => r.json())) as { data: { id: string } }).data;

    const summary = ((await runAlerts(owner).then((r) => r.json())) as { data: Summary }).data;
    expect(summary.subjects.submittalsOverdue).toBeGreaterThanOrEqual(1);

    // The ball-in-court holder (engineer) received the nudge for this submittal.
    const nudges = (await feed(eng)).filter(
      (nn) => nn.type === 'submittal.review_overdue' && nn.payload.submittalId === sub.id,
    );
    expect(nudges).toHaveLength(1);
    expect(Number(nudges[0].payload.daysOverdue)).toBeGreaterThanOrEqual(1);

    // Idempotent per day.
    await runAlerts(owner);
    const after = (await feed(eng)).filter(
      (nn) => nn.type === 'submittal.review_overdue' && nn.payload.submittalId === sub.id,
    );
    expect(after).toHaveLength(1);
  });

  it('nudges the assignee of an overdue NCR', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);

    // The engineer raises an NCR assigned to themselves with a close-by date of
    // yesterday → overdue. (due_date is back-datable through the API, so this
    // fan-out is provable end-to-end.)
    const ncr = ((await h.call('/ncrs', {
      tok: eng, org: ACME, method: 'POST',
      body: { projectId: PROJECT, title: 'Overdue honeycombing', description: 'Voids below spec', assigneeId: ENGINEER, dueDate: dateIn(-1) },
    }).then((r) => r.json())) as { data: { id: string } }).data;

    const summary = ((await runAlerts(owner).then((r) => r.json())) as { data: Summary }).data;
    expect(summary.subjects.ncrsOverdue).toBeGreaterThanOrEqual(1);

    // The assignee (engineer) received the nudge for this NCR.
    const nudges = (await feed(eng)).filter(
      (nn) => nn.type === 'ncr.close_overdue' && nn.payload.ncrId === ncr.id,
    );
    expect(nudges).toHaveLength(1);
    expect(Number(nudges[0].payload.daysOverdue)).toBeGreaterThanOrEqual(1);

    // Idempotent per day.
    await runAlerts(owner);
    const after = (await feed(eng)).filter(
      (nn) => nn.type === 'ncr.close_overdue' && nn.payload.ncrId === ncr.id,
    );
    expect(after).toHaveLength(1);
  });
});
