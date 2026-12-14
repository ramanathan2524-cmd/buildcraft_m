/**
 * HTTP e2e for submittals (phase 3, document management). Against a real
 * database through the restricted runtime role:
 *   • an engineer prepares a submittal, adds a revision and submits it;
 *   • review is maker-checker — the submitter cannot review their own revision,
 *     and schedule:review is required (the engineer lacks it);
 *   • a revise_and_resubmit disposition keeps the submittal open and sends the
 *     ball back to the author; an approved disposition closes it and records the
 *     current revision;
 *   • only one revision may be in flight at a time;
 *   • optimistic concurrency (If-Match) and cross-tenant isolation.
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
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

const dayFromNow = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

interface Submittal { id: string; number: string; status: string; ball_in_court: string | null; current_revision_id: string | null; version: number }
interface Revision { id: string; revision: string; status: string; disposition: string | null; submitted_by: string | null; version: number }
interface Detail { submittal: Submittal; revisions: Revision[]; latestDisposition: string | null }

d('HTTP e2e — submittals', () => {
  let h: E2EHarness;

  beforeAll(async () => {
    h = await createHarness();
    // Some cases have the Owner author a submittal / be ball-in-court; the seed
    // does not enrol the Owner on the seeded project and project-scoped writes
    // require membership, so enrol them first.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterAll(async () => { await h?.close(); });

  async function createSubmittal(tok: string, body: Record<string, unknown> = {}): Promise<Submittal> {
    return ((await (await h.call('/submittals', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Rebar shop drawings', ...body } })).json()) as { data: Submittal }).data;
  }
  async function addRevision(tok: string, submittalId: string, body: Record<string, unknown> = {}): Promise<Revision> {
    return ((await (await h.call(`/submittals/${submittalId}/revisions`, { tok, org: ACME, method: 'POST', body })).json()) as { data: Revision }).data;
  }
  async function submitRev(tok: string, revId: string, version: number) {
    return h.call(`/submittals/revisions/${revId}/submit`, { tok, org: ACME, method: 'POST', headers: { 'if-match': String(version) } });
  }
  async function reviewRev(tok: string, revId: string, version: number, disposition: string) {
    return h.call(`/submittals/revisions/${revId}/review`, { tok, org: ACME, method: 'POST', body: { disposition }, headers: { 'if-match': String(version) } });
  }
  async function detail(tok: string, id: string): Promise<Detail> {
    return ((await (await h.call(`/submittals/${id}`, { tok, org: ACME })).json()) as { data: Detail }).data;
  }

  it('prepares, submits and approves a submittal — closing it with a current revision', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const sub = await createSubmittal(eng, { specSection: '03 30 00', submittalType: 'shop_drawing' });
    expect(sub.number).toMatch(/^SUB-\d{3}$/);
    expect(sub.status).toBe('open');

    let rev = await addRevision(eng, sub.id, { notes: 'Issue for review' });
    expect(rev.revision).toBe('0');
    expect(rev.status).toBe('draft');

    rev = ((await (await submitRev(eng, rev.id, rev.version)).json()) as { data: Revision }).data;
    expect(rev.status).toBe('submitted');
    expect(rev.submitted_by).toBe(ENGINEER);

    // Engineer lacks submittal:review.
    expect((await reviewRev(eng, rev.id, rev.version, 'approved')).status).toBe(403);

    const res = await reviewRev(owner, rev.id, rev.version, 'approved');
    expect(res.status).toBe(201);
    expect(((await res.json()) as { data: Revision }).data.disposition).toBe('approved');

    const det = await detail(eng, sub.id);
    expect(det.submittal.status).toBe('closed');
    expect(det.submittal.current_revision_id).toBe(rev.id);
    expect(det.latestDisposition).toBe('approved');
  });

  it('revise_and_resubmit keeps the submittal open and sends the ball back to the author', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const sub = await createSubmittal(eng, { ballInCourt: OWNER });
    let r0 = await addRevision(eng, sub.id);
    r0 = ((await (await submitRev(eng, r0.id, r0.version)).json()) as { data: Revision }).data;

    expect((await reviewRev(owner, r0.id, r0.version, 'revise_and_resubmit')).status).toBe(201);
    const det = await detail(eng, sub.id);
    expect(det.submittal.status).toBe('open');
    expect(det.submittal.ball_in_court).toBe(ENGINEER); // back to the author

    // Now a fresh revision is allowed; it is rev '1'.
    const r1 = await addRevision(eng, sub.id);
    expect(r1.revision).toBe('1');
  });

  it('refuses a second in-flight revision while one is open', async () => {
    const eng = await h.token(ENGINEER);
    const sub = await createSubmittal(eng);
    await addRevision(eng, sub.id); // draft r0 in flight
    const res = await h.call(`/submittals/${sub.id}/revisions`, { tok: eng, org: ACME, method: 'POST', body: {} });
    expect(res.status).toBe(400);
  });

  it('the submitter cannot review their own revision even with the permission', async () => {
    // The owner both submits and tries to review → blocked by maker-checker.
    const owner = await h.token(OWNER);
    const sub = await createSubmittal(owner);
    let rev = await addRevision(owner, sub.id);
    rev = ((await (await submitRev(owner, rev.id, rev.version)).json()) as { data: Revision }).data;
    expect((await reviewRev(owner, rev.id, rev.version, 'approved')).status).toBe(403);
  });

  it('a stale If-Match on submit → 409', async () => {
    const eng = await h.token(ENGINEER);
    const sub = await createSubmittal(eng);
    const rev = await addRevision(eng, sub.id);
    expect((await submitRev(eng, rev.id, rev.version)).status).toBe(201);
    expect((await submitRev(eng, rev.id, rev.version)).status).toBe(409); // stale version
  });

  it('the review worklist carries overdue submittals, scopes to the ball-holder, and excludes on-track ones', async () => {
    const eng = await h.token(ENGINEER);

    interface WorklistItem { id: string; number: string; state: string; requiredBy: string; daysRemaining: number; ballInCourt: string | null }
    const worklist = async (q: string) =>
      ((await (await h.call(`/submittals/review-due${q}`, { tok: eng, org: ACME })).json()) as { data: WorklistItem[] }).data;

    // Overdue (required_by in the past), on the engineer's court; and a future one.
    const overdue = await createSubmittal(eng, { requiredBy: dayFromNow(-2), ballInCourt: ENGINEER });
    const future = await createSubmittal(eng, { requiredBy: dayFromNow(20), ballInCourt: ENGINEER });

    const all = await worklist(`?projectId=${PROJECT}`);
    const mineOverdue = all.find((i) => i.id === overdue.id);
    expect(mineOverdue?.state).toBe('overdue');
    expect(mineOverdue?.daysRemaining).toBeLessThan(0);
    expect(all.some((i) => i.id === future.id)).toBe(false); // on_track → excluded

    // scope=mine keeps the engineer's overdue submittal (ball-in-court === caller).
    const mine = await worklist(`?projectId=${PROJECT}&scope=mine`);
    expect(mine.some((i) => i.id === overdue.id)).toBe(true);

    // A client without submittal:read cannot reach the worklist.
    expect((await h.call(`/submittals/review-due?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s submittals [§15.17]', async () => {
    const eng = await h.token(ENGINEER);
    await createSubmittal(eng);
    const res = await h.call(`/submittals?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Submittal[] }).data).toHaveLength(0);
  });
});
