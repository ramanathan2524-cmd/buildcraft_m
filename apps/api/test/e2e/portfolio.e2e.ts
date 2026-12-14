/**
 * HTTP e2e for the cross-project portfolio dashboard (phase 7). Against a real
 * database through the restricted runtime role:
 *   • portfolio:read gates the overview; the client (no portfolio:read) is refused;
 *   • the overview rolls up live operational health across active projects — newly
 *     created assets, open defects, active/overdue PPM schedules and draft handover
 *     packages are all reflected in the owning project's rollup and the org totals.
 * Deltas are asserted with >= so the spec is robust to other specs sharing the DB.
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

interface ProjectRollup {
  projectId: string;
  assets: number;
  assetsActive: number;
  openDefects: number;
  schedulesActive: number;
  overdueSchedules: number;
  handover: { draft: number; issued: number; accepted: number; rejected: number };
}
interface Overview {
  horizonDays: number;
  generatedAt: string;
  totals: { projects: number; assets: number; openDefects: number } & Record<string, unknown>;
  byProject: ProjectRollup[];
}

d('HTTP e2e — portfolio dashboard', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const overview = async (tok: string): Promise<Overview> =>
    ((await (await h.call('/portfolio/overview', { tok, org: ACME })).json()) as { data: Overview }).data;
  const rowFor = (o: Overview, pid: string): ProjectRollup =>
    o.byProject.find((p) => p.projectId === pid) ?? {
      projectId: pid, assets: 0, assetsActive: 0, openDefects: 0, schedulesActive: 0, overdueSchedules: 0,
      handover: { draft: 0, issued: 0, accepted: 0, rejected: 0 },
    };

  it('portfolio:read gates the overview (client refused)', async () => {
    expect((await h.call('/portfolio/overview', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
    const ok = await h.call('/portfolio/overview', { tok: await h.token(OWNER), org: ACME });
    expect(ok.status).toBe(200);
    const o = ((await ok.json()) as { data: Overview }).data;
    expect(o.horizonDays).toBe(90);
    expect(typeof o.generatedAt).toBe('string');
    expect(o.totals.projects).toBeGreaterThanOrEqual(1);
    expect(o.byProject.some((p) => p.projectId === PROJECT)).toBe(true);
  });

  it('reflects freshly created operational data in the project rollup and org totals', async () => {
    const owner = await h.token(OWNER);
    const before = await overview(owner);
    const b = rowFor(before, PROJECT);

    // One asset, one open defect against it, one active+overdue schedule, one draft handover.
    const asset = ((await h.call('/assets', {
      tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, name: 'Portfolio chiller', category: 'hvac' },
    }).then((r) => r.json())) as { data: { id: string } }).data;
    await h.call(`/assets/${asset.id}/defects`, { tok: owner, org: ACME, method: 'POST', body: { title: 'Portfolio defect', severity: 'high' } });
    await h.call('/maintenance/schedules', {
      tok: owner, org: ACME, method: 'POST', body: { assetId: asset.id, title: 'Overdue PPM', frequencyDays: 365, firstDue: dateIn(-1) },
    });
    await h.call('/handover', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Portfolio handover' } });

    const after = await overview(owner);
    const a = rowFor(after, PROJECT);

    expect(a.assets).toBeGreaterThanOrEqual(b.assets + 1);
    expect(a.assetsActive).toBeGreaterThanOrEqual(b.assetsActive + 1);
    expect(a.openDefects).toBeGreaterThanOrEqual(b.openDefects + 1);
    expect(a.schedulesActive).toBeGreaterThanOrEqual(b.schedulesActive + 1);
    expect(a.overdueSchedules).toBeGreaterThanOrEqual(b.overdueSchedules + 1);
    expect(a.handover.draft).toBeGreaterThanOrEqual(b.handover.draft + 1);

    // Org totals move too.
    expect(after.totals.assets).toBeGreaterThanOrEqual(before.totals.assets + 1);
    expect(after.totals.openDefects).toBeGreaterThanOrEqual(before.totals.openDefects + 1);
  });

  it('action-items rolls up overdue RFI/submittal/NCR across the three cycles', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const yesterday = dateIn(-1);

    interface Counts { overdue: number; dueSoon: number }
    interface ProjectAction { projectId: string; rfis: Counts; submittals: Counts; ncrs: Counts; overdue: number; dueSoon: number }
    interface Rollup { generatedAt: string; totals: { rfis: Counts; submittals: Counts; ncrs: Counts; overdue: number; dueSoon: number }; byProject: ProjectAction[] }
    const actionItems = async (tok: string): Promise<Rollup> =>
      ((await (await h.call('/portfolio/action-items', { tok, org: ACME })).json()) as { data: Rollup }).data;

    // portfolio:read gates it — a client is refused.
    expect((await h.call('/portfolio/action-items', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);

    const before = await actionItems(owner);
    const b = before.byProject.find((p) => p.projectId === PROJECT) ?? { rfis: { overdue: 0, dueSoon: 0 }, submittals: { overdue: 0, dueSoon: 0 }, ncrs: { overdue: 0, dueSoon: 0 }, overdue: 0, dueSoon: 0 } as ProjectAction;

    // One overdue of each kind on PROJECT (due_date / required_by back-dated).
    await h.call('/rfis', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, subject: 'Rollup clash', question: 'Resolve the clash', dueDate: yesterday } });
    await h.call('/submittals', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Rollup submittal', requiredBy: yesterday } });
    await h.call('/ncrs', { tok: eng, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Rollup NCR', description: 'Non-conformance details', dueDate: yesterday } });

    const after = await actionItems(owner);
    const a = after.byProject.find((p) => p.projectId === PROJECT)!;

    expect(a.rfis.overdue).toBeGreaterThanOrEqual(b.rfis.overdue + 1);
    expect(a.submittals.overdue).toBeGreaterThanOrEqual(b.submittals.overdue + 1);
    expect(a.ncrs.overdue).toBeGreaterThanOrEqual(b.ncrs.overdue + 1);
    expect(a.overdue).toBeGreaterThanOrEqual(b.overdue + 3);
    expect(after.totals.overdue).toBeGreaterThanOrEqual(before.totals.overdue + 3);
  });
});
