/**
 * HTTP e2e for resource / Gantt planning (phase 5, slice 12). Against a real
 * database through the restricted runtime role:
 *   • an engineer builds a WBS of activities with FS dependencies, and the
 *     /schedule endpoint computes CPM dates, the critical path and calendar
 *     dates against a start anchor;
 *   • a dependency that would form a cycle is rejected;
 *   • resource planned cost = units × rate × duration, and re-deriving when the
 *     activity duration changes; project planned cost rolls up;
 *   • duration-weighted percent-complete rollup;
 *   • baselining is gated by schedule:baseline (engineer forbidden, owner may)
 *     and freezes baseline dates;
 *   • optimistic concurrency and cross-tenant isolation.
 *
 * Each test cleans up the activities it creates (cascade removes deps/resources)
 * so the per-project schedule view stays independent across tests.
 */
import { afterEach, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Activity { id: string; name: string; duration_days: number; version: number }
interface SchedActivity extends Activity {
  earlyStart: number; earlyFinish: number; totalFloat: number; critical: boolean;
  startDate: string | null; finishDate: string | null; baseline_start: string | null; baseline_finish: string | null;
}
interface Schedule {
  projectDurationDays: number; startDate: string | null; finishDate: string | null;
  hasCycle: boolean; percentComplete: string; plannedCost: string; criticalPath: string[];
  activities: SchedActivity[]; dependencies: { id: string }[];
}
interface Resource { id: string; planned_cost: string; version: number }

d('HTTP e2e — resource / Gantt planning', () => {
  let h: E2EHarness;
  const created: string[] = [];

  beforeAll(async () => {
    h = await createHarness();
    // Enrol the Owner on the seeded project (the seed leaves them off it as a
    // non-member control); project-scoped writes require membership.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterEach(async () => {
    const owner = await h.token(OWNER);
    for (const id of created.splice(0)) {
      await h.call(`/planning/activities/${id}`, { tok: owner, org: ACME, method: 'DELETE' });
    }
  });
  afterAll(async () => { await h?.close(); });

  async function newActivity(tok: string, body: Record<string, unknown>): Promise<Activity> {
    const a = ((await (await h.call(`/planning/projects/${PROJECT}/activities`, { tok, org: ACME, method: 'POST', body })).json()) as { data: Activity }).data;
    created.push(a.id);
    return a;
  }
  async function addDep(tok: string, predecessorId: string, successorId: string, extra: Record<string, unknown> = {}) {
    return h.call(`/planning/projects/${PROJECT}/dependencies`, { tok, org: ACME, method: 'POST', body: { predecessorId, successorId, ...extra } });
  }
  async function getSchedule(tok: string, start?: string): Promise<Schedule> {
    const q = start ? `?start=${start}` : '';
    return ((await (await h.call(`/planning/projects/${PROJECT}/schedule${q}`, { tok, org: ACME })).json()) as { data: Schedule }).data;
  }
  const byId = (s: Schedule, id: string) => s.activities.find((a) => a.id === id)!;

  it('computes CPM dates and the critical path for an FS chain, mapped to calendar dates', async () => {
    const eng = await h.token(ENGINEER);
    const a = await newActivity(eng, { name: 'Excavation', durationDays: 2 });
    const b = await newActivity(eng, { name: 'Foundation', durationDays: 3 });
    const c = await newActivity(eng, { name: 'Columns', durationDays: 1 });
    expect((await addDep(eng, a.id, b.id)).status).toBe(201);
    expect((await addDep(eng, b.id, c.id)).status).toBe(201);

    const s = await getSchedule(eng, '2026-01-01');
    expect(s.hasCycle).toBe(false);
    expect(s.projectDurationDays).toBe(6);
    expect(s.finishDate).toBe('2026-01-07');
    expect(byId(s, a.id)).toMatchObject({ earlyStart: 0, earlyFinish: 2, critical: true, startDate: '2026-01-01', finishDate: '2026-01-03' });
    expect(byId(s, b.id)).toMatchObject({ earlyStart: 2, earlyFinish: 5, critical: true });
    expect(byId(s, c.id)).toMatchObject({ earlyStart: 5, earlyFinish: 6, critical: true, finishDate: '2026-01-07' });
    expect(s.criticalPath).toEqual(expect.arrayContaining([a.id, b.id, c.id]));
  });

  it('gives a parallel shorter branch float and keeps it off the critical path', async () => {
    const eng = await h.token(ENGINEER);
    const start = await newActivity(eng, { name: 'Start', isMilestone: true });
    const long = await newActivity(eng, { name: 'Long', durationDays: 5 });
    const short = await newActivity(eng, { name: 'Short', durationDays: 2 });
    const end = await newActivity(eng, { name: 'End', isMilestone: true });
    await addDep(eng, start.id, long.id);
    await addDep(eng, start.id, short.id);
    await addDep(eng, long.id, end.id);
    await addDep(eng, short.id, end.id);

    const s = await getSchedule(eng);
    expect(s.projectDurationDays).toBe(5);
    expect(byId(s, long.id).critical).toBe(true);
    expect(byId(s, long.id).totalFloat).toBe(0);
    expect(byId(s, short.id).critical).toBe(false);
    expect(byId(s, short.id).totalFloat).toBe(3);
    expect(s.startDate).toBeNull(); // no anchor passed → no calendar dates
    expect(byId(s, short.id).startDate).toBeNull();
  });

  it('rejects a dependency that would create a cycle', async () => {
    const eng = await h.token(ENGINEER);
    const a = await newActivity(eng, { name: 'A', durationDays: 1 });
    const b = await newActivity(eng, { name: 'B', durationDays: 1 });
    await addDep(eng, a.id, b.id);
    expect((await addDep(eng, b.id, a.id)).status).toBe(400); // closes a loop
    // self-dependency is likewise refused
    expect((await addDep(eng, a.id, a.id)).status).toBe(400);
  });

  it('planned cost = units × rate × duration, re-derived when duration changes; rolls up', async () => {
    const eng = await h.token(ENGINEER);
    let a = await newActivity(eng, { name: 'Brickwork', durationDays: 4 });
    const res = ((await (await h.call(`/planning/activities/${a.id}/resources`, {
      tok: eng, org: ACME, method: 'POST', body: { resourceType: 'labor', name: 'Mason crew', units: 3, rate: 500 },
    })).json()) as { data: Resource }).data;
    // 3 × 500 × 4 days = 6000
    expect(Number(res.planned_cost)).toBe(6000);
    let s = await getSchedule(eng);
    expect(Number(s.plannedCost)).toBe(6000);

    // Halve the duration → planned cost re-derives to 3000.
    a = ((await (await h.call(`/planning/activities/${a.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { durationDays: 2 }, headers: { 'if-match': String(a.version) },
    })).json()) as { data: Activity }).data;
    s = await getSchedule(eng);
    expect(Number(s.plannedCost)).toBe(3000);
  });

  it('project percent-complete is duration-weighted', async () => {
    const eng = await h.token(ENGINEER);
    const a = await newActivity(eng, { name: 'Big', durationDays: 8 });
    const b = await newActivity(eng, { name: 'Small', durationDays: 2 });
    // Big 50% done, Small 0% → weighted (8×50 + 2×0) / 10 = 40%.
    await h.call(`/planning/activities/${a.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { percentComplete: 50, status: 'in_progress' }, headers: { 'if-match': String(a.version) } });
    void b;
    const s = await getSchedule(eng);
    expect(Number(s.percentComplete)).toBe(40);
  });

  it('baselining is gated by schedule:baseline and freezes baseline dates', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const a = await newActivity(eng, { name: 'Setup', durationDays: 3 });
    const b = await newActivity(eng, { name: 'Build', durationDays: 4 });
    await addDep(eng, a.id, b.id);

    // Engineer has schedule:read/write but NOT schedule:baseline.
    expect((await h.call(`/planning/projects/${PROJECT}/baseline`, { tok: eng, org: ACME, method: 'POST', body: { startDate: '2026-03-02' } })).status).toBe(403);

    const res = await h.call(`/planning/projects/${PROJECT}/baseline`, { tok: owner, org: ACME, method: 'POST', body: { startDate: '2026-03-02' } });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { data: { baselined: number } }).data.baselined).toBe(2);

    const s = await getSchedule(eng, '2026-03-02');
    expect(byId(s, a.id).baseline_start).toBe('2026-03-02');
    expect(byId(s, a.id).baseline_finish).toBe('2026-03-05');
    expect(byId(s, b.id).baseline_start).toBe('2026-03-05');
    expect(byId(s, b.id).baseline_finish).toBe('2026-03-09');
  });

  it('a stale If-Match on an activity update → 409', async () => {
    const eng = await h.token(ENGINEER);
    const a = await newActivity(eng, { name: 'Race', durationDays: 1 });
    expect((await h.call(`/planning/activities/${a.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { name: 'Race v2' }, headers: { 'if-match': String(a.version) } })).status).toBe(200);
    expect((await h.call(`/planning/activities/${a.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { name: 'Race v3' }, headers: { 'if-match': String(a.version) } })).status).toBe(409);
  });

  it('another tenant cannot see this org’s schedule activities [§15.17]', async () => {
    const eng = await h.token(ENGINEER);
    await newActivity(eng, { name: 'Private', durationDays: 1 });
    const res = await h.call(`/planning/activities?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Activity[] }).data).toHaveLength(0);
  });
});
