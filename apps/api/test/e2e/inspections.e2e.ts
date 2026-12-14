/**
 * HTTP e2e for inspections: configurable templates, instance creation, pass/fail/NA
 * responses, submit (all-answered gate), signed approval (pass/fail), reinspection,
 * permission boundaries, optimistic concurrency, and cross-tenant isolation.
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

interface Inspection {
  id: string;
  status: string;
  version: number;
  signed_by: string | null;
  parent_inspection_id: string | null;
}
interface Item {
  id: string;
  response: string;
}
interface Detail {
  inspection: Inspection;
  items: Item[];
}

d('HTTP e2e — inspections', () => {
  let h: E2EHarness;
  let templateId: string;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function newTemplate(tok: string) {
    return h.call('/inspections/templates', {
      tok, org: ACME, method: 'POST',
      body: { name: 'Pre-pour checklist', items: ['Rebar spacing correct', 'Formwork secure'] },
    });
  }
  async function createInspection(tok: string): Promise<Detail> {
    const res = await h.call('/inspections', {
      tok, org: ACME, method: 'POST', body: { projectId: PROJECT, templateId },
    });
    expect([200, 201]).toContain(res.status);
    return ((await res.json()) as { data: Detail }).data;
  }

  it('owner creates a template; engineer (no inspection:approve) cannot', async () => {
    const eng = await newTemplate(await h.token(ENGINEER));
    expect(eng.status).toBe(403);

    const res = await newTemplate(await h.token(OWNER));
    expect([200, 201]).toContain(res.status);
    templateId = ((await res.json()) as { data: { id: string; itemCount: number } }).data.id;
    expect(templateId).toBeTruthy();
  });

  it('engineer creates an inspection from the template with items copied as pending', async () => {
    const detail = await createInspection(await h.token(ENGINEER));
    expect(detail.inspection.status).toBe('draft');
    expect(detail.items).toHaveLength(2);
    expect(detail.items.every((i) => i.response === 'pending')).toBe(true);
  });

  it('enrolled client reads inspections (scoped inspection:read since 0041)', async () => {
    // The Client holds project-scoped inspection:read and is enrolled on the
    // seeded project → 200 (RLS confines rows to their projects).
    const res = await h.call(`/inspections?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(res.status).toBe(200);
  });

  it('full flow: respond → submit(all-answered gate) → signed approval(failed) → reinspect', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const detail = await createInspection(eng);
    const insp = detail.inspection;

    // submit before answering is rejected
    const early = await h.call(`/inspections/${insp.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(insp.version) },
    });
    expect(early.status).toBe(400);

    // answer items: one pass, one fail
    const r1 = await h.call(`/inspections/${insp.id}/items/${detail.items[0].id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { response: 'pass' },
    });
    expect(r1.status).toBe(200);
    const r2 = await h.call(`/inspections/${insp.id}/items/${detail.items[1].id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { response: 'fail', comment: 'Formwork loose at corner' },
    });
    expect(r2.status).toBe(200);

    // submit
    const sub = await h.call(`/inspections/${insp.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(insp.version) },
    });
    expect(sub.status).toBe(201);
    const submitted = ((await sub.json()) as { data: Inspection }).data;
    expect(submitted.status).toBe('submitted');

    // engineer cannot approve
    const engApprove = await h.call(`/inspections/${insp.id}/approve`, {
      tok: eng, org: ACME, method: 'POST', body: { result: 'failed', signature: 'Ravi' },
      headers: { 'if-match': String(submitted.version) },
    });
    expect(engApprove.status).toBe(403);

    // owner approve requires a signature
    const noSig = await h.call(`/inspections/${insp.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', body: { result: 'failed' },
      headers: { 'if-match': String(submitted.version) },
    });
    expect(noSig.status).toBe(400);

    // owner approve (failed) with signature
    const approve = await h.call(`/inspections/${insp.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', body: { result: 'failed', signature: 'Asha (Owner)' },
      headers: { 'if-match': String(submitted.version) },
    });
    expect(approve.status).toBe(201);
    const approved = ((await approve.json()) as { data: Inspection }).data;
    expect(approved.status).toBe('failed');
    expect(approved.signed_by).toBe(OWNER);

    // reinspect spawns a linked follow-up (engineer is a project member)
    const re = await h.call(`/inspections/${insp.id}/reinspect`, { tok: eng, org: ACME, method: 'POST' });
    expect(re.status).toBe(201);
    const child = ((await re.json()) as { data: Detail }).data;
    expect(child.inspection.parent_inspection_id).toBe(insp.id);
    expect(child.inspection.status).toBe('draft');
    expect(child.items).toHaveLength(2);
  });

  it('cannot approve a draft (not submitted) → 400', async () => {
    const owner = await h.token(OWNER);
    const detail = await createInspection(await h.token(ENGINEER));
    const res = await h.call(`/inspections/${detail.inspection.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', body: { result: 'passed', signature: 'Asha' },
      headers: { 'if-match': String(detail.inspection.version) },
    });
    expect(res.status).toBe(400);
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const eng = await h.token(ENGINEER);
    const detail = await createInspection(eng);
    for (const it of detail.items) {
      await h.call(`/inspections/${detail.inspection.id}/items/${it.id}`, {
        tok: eng, org: ACME, method: 'PATCH', body: { response: 'na' },
      });
    }
    const ok = await h.call(`/inspections/${detail.inspection.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(detail.inspection.version) },
    });
    expect(ok.status).toBe(201);
    const stale = await h.call(`/inspections/${detail.inspection.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(detail.inspection.version) },
    });
    expect(stale.status).toBe(409);
  });

  it('another tenant cannot see this org’s inspections [§15.17]', async () => {
    const res = await h.call(`/inspections?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Inspection[] }).data).toHaveLength(0);
  });

  it('analytics reports the status mix, pass rate and per-template breakdown', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    // Drive one fresh inspection all the way to a signed PASS.
    const detail = await createInspection(eng);
    for (const it of detail.items) {
      await h.call(`/inspections/${detail.inspection.id}/items/${it.id}`, {
        tok: eng, org: ACME, method: 'PATCH', body: { response: 'pass' },
      });
    }
    const sub = await h.call(`/inspections/${detail.inspection.id}/submit`, {
      tok: eng, org: ACME, method: 'POST', headers: { 'if-match': String(detail.inspection.version) },
    });
    const submitted = ((await sub.json()) as { data: Inspection }).data;
    const appr = await h.call(`/inspections/${detail.inspection.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', body: { result: 'passed', signature: 'Asha' },
      headers: { 'if-match': String(submitted.version) },
    });
    expect(appr.status).toBe(201);

    interface Stats { total: number; open: number; decided: number; byStatus: Record<string, number>; passRate: number | null }
    interface Analytics { overall: Stats; byTemplate: (Stats & { templateId: string | null })[] }
    const a = ((await (await h.call(`/inspections/analytics?projectId=${PROJECT}`, { tok: eng, org: ACME })).json()) as { data: Analytics }).data;

    // At least the pass we just signed is reflected; rates are a 0–100 percent.
    expect(a.overall.byStatus.passed).toBeGreaterThanOrEqual(1);
    expect(a.overall.decided).toBeGreaterThanOrEqual(1);
    expect(a.overall.passRate).toBeGreaterThan(0);
    expect(a.overall.passRate).toBeLessThanOrEqual(100);
    // Our template bucket is present.
    expect(a.byTemplate.some((t) => t.templateId === templateId)).toBe(true);

    // projectId is required (400 without it). The enrolled client holds scoped
    // inspection:read (0041), so analytics for their own project is 200.
    expect((await h.call('/inspections/analytics', { tok: eng, org: ACME })).status).toBe(400);
    expect((await h.call(`/inspections/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(200);
  });
});
