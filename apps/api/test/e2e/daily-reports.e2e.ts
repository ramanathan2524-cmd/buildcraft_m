/**
 * HTTP e2e for daily reports: consolidate metrics, edit draft, supervisor submit
 * (report:submit gate), no-overwrite of submitted reports, optimistic concurrency,
 * permission scoping, and cross-tenant isolation.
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
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';
const TODAY = new Date().toISOString().slice(0, 10);

interface Report {
  id: string;
  status: string;
  version: number;
  summary: string | null;
  submitted_by: string | null;
  metrics: Record<string, number>;
}

d('HTTP e2e — daily reports', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
    // Enrol the Owner on the seeded project (the seed leaves them off it as a
    // non-member control); the coverage case has the owner generate reports.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterAll(async () => {
    await h?.close();
  });

  async function generate(tok: string) {
    return h.call('/daily-reports/generate', {
      tok, org: ACME, method: 'POST', body: { projectId: PROJECT, reportDate: TODAY },
    });
  }

  it('engineer consolidates a daily report with a metrics snapshot', async () => {
    const res = await generate(await h.token(ENGINEER));
    expect([200, 201]).toContain(res.status);
    const r = ((await res.json()) as { data: Report }).data;
    expect(r.status).toBe('draft');
    expect(typeof r.metrics).toBe('object');
    expect(r.metrics).toHaveProperty('issues_raised');
    expect(r.metrics).toHaveProperty('attendance_count');
  });

  it('regenerating reflects newly added site data', async () => {
    const tok = await h.token(ENGINEER);
    const before = ((await (await generate(tok)).json()) as { data: Report }).data.metrics.issues_raised;
    // Raise an issue today, then regenerate.
    await h.call('/issues', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'DR counted issue' } });
    const after = ((await (await generate(tok)).json()) as { data: Report }).data.metrics.issues_raised;
    expect(after).toBeGreaterThan(before);
  });

  it('non-member cannot generate (403); enrolled client lists their project (scoped report:read)', async () => {
    // A non-member of a project cannot generate its report. All seeded Acme
    // users are members of the seeded PROJECT, so use a fresh project (its
    // creator — the owner — is auto-enrolled, the engineer is not).
    const owner = await h.token(OWNER);
    const p2 = (((await h.call('/projects', { tok: owner, org: ACME, method: 'POST', body: { name: 'DR Non-member Scope' } }).then((r) => r.json())) as { data: { id: string } }).data).id;
    const engGen = await h.call('/daily-reports/generate', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { projectId: p2, reportDate: TODAY } });
    expect(engGen.status).toBe(403); // engineer is not a member of p2

    // Since 0041 the Client holds project-scoped report:read and is enrolled on
    // the seeded project → 200 (RLS confines the rows to their projects).
    const list = await h.call(`/daily-reports?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(list.status).toBe(200);
  });

  it('edit draft; preparer cannot submit; supervisor can; submitted is locked', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let r = ((await (await generate(eng)).json()) as { data: Report }).data;

    // edit the draft summary (If-Match)
    const edit = await h.call(`/daily-reports/${r.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { summary: 'Foundation work progressed' },
      headers: { 'if-match': String(r.version) },
    });
    expect(edit.status).toBe(200);
    r = ((await edit.json()) as { data: Report }).data;
    expect(r.summary).toBe('Foundation work progressed');

    // engineer (no report:submit) cannot submit
    const engSubmit = await h.call(`/daily-reports/${r.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(r.version) },
    });
    expect(engSubmit.status).toBe(403);

    // owner (report:submit) submits
    const sub = await h.call(`/daily-reports/${r.id}/submit`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(r.version) },
    });
    expect(sub.status).toBe(201);
    const submitted = ((await sub.json()) as { data: Report }).data;
    expect(submitted.status).toBe('submitted');
    expect(submitted.submitted_by).toBe(OWNER);

    // editing a submitted report is rejected
    const lateEdit = await h.call(`/daily-reports/${r.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { summary: 'too late' },
      headers: { 'if-match': String(submitted.version) },
    });
    expect(lateEdit.status).toBe(409);

    // regenerating returns the submitted report as-is (no silent overwrite)
    const regen = ((await (await generate(eng)).json()) as { data: Report }).data;
    expect(regen.status).toBe('submitted');
  });

  it('coverage reports today as covered once a report is submitted', async () => {
    const owner = await h.token(OWNER);
    // Ensure today's report exists and is submitted.
    const rep = ((await (await generate(owner)).json()) as { data: Report }).data;
    if (rep.status !== 'submitted') {
      await h.call(`/daily-reports/${rep.id}/submit`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(rep.version) } });
    }

    interface Coverage {
      windowDays: number; submittedDays: number; draftDays: number; missingDays: number;
      missingDates: string[]; coverageRate: number | null; currentStreak: number; lastSubmittedDate: string | null;
    }
    const res = await h.call(`/daily-reports/coverage?projectId=${PROJECT}&days=7`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const c = ((await res.json()) as { data: Coverage }).data;
    expect(c.windowDays).toBe(7);
    expect(c.submittedDays).toBeGreaterThanOrEqual(1);
    expect(c.lastSubmittedDate).toBe(TODAY);
    expect(c.currentStreak).toBeGreaterThanOrEqual(1); // today is submitted
    expect(c.submittedDays + c.draftDays + c.missingDays).toBe(c.windowDays);
    expect(c.missingDates).toHaveLength(c.missingDays);

    // report:read gates it — a worker (no report:read) is refused.
    expect((await h.call(`/daily-reports/coverage?projectId=${PROJECT}`, { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s daily reports [§15.17]', async () => {
    const res = await h.call(`/daily-reports?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Report[] }).data).toHaveLength(0);
  });
});
