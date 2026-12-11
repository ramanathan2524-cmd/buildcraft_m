/**
 * HTTP e2e for planned preventive maintenance (phase 7). Against a real database
 * through the restricted runtime role:
 *   • maintenance:plan gates schedule creation and the PPM run; the engineer
 *     (read + perform) and client (no maintenance) are refused where they lack it;
 *   • running PPM materialises a work order for a due schedule and advances its
 *     next-due date; a second run does not duplicate the occurrence;
 *   • a work order walks open → completed → verified, with maker-checker on
 *     verification (the hand that completed it cannot sign it off), and the
 *     engineer (no maintenance:verify) cannot verify;
 *   • cross-tenant isolation — another org never sees this org's schedules.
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

const dateIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

interface Asset { id: string; version: number }
interface Schedule { id: string; code: string; next_due: string; status: string; version: number }
interface WorkOrder { id: string; schedule_id: string | null; code: string; status: string; version: number }

d('HTTP e2e — planned preventive maintenance', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  // A commissioned asset to hang maintenance on.
  const newAsset = async (tok: string, name: string) =>
    ((await h.call('/assets', {
      tok, org: ACME, method: 'POST',
      body: { projectId: PROJECT, name, category: 'hvac' },
    }).then((r) => r.json())) as { data: Asset }).data;

  // A schedule already due yesterday, next occurrence a year out so a single run
  // picks it up exactly once.
  const newDueSchedule = async (tok: string, assetId: string, title: string) =>
    ((await h.call('/maintenance/schedules', {
      tok, org: ACME, method: 'POST',
      body: { assetId, title, frequencyDays: 365, firstDue: dateIn(-1) },
    }).then((r) => r.json())) as { data: Schedule }).data;

  it('maintenance:plan gates schedule creation and the run (engineer & client refused)', async () => {
    const owner = await h.token(OWNER);
    const asset = await newAsset(owner, 'Chiller PPM-gate');
    const body = { assetId: asset.id, title: 'Quarterly service', frequencyDays: 90, firstDue: dateIn(7) };
    expect((await h.call('/maintenance/schedules', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body })).status).toBe(403);
    expect((await h.call('/maintenance/schedules', { tok: await h.token(CLIENT), org: ACME, method: 'POST', body })).status).toBe(403);
    expect((await h.call('/maintenance/run', { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);
    const ok = await h.call('/maintenance/schedules', { tok: owner, org: ACME, method: 'POST', body });
    expect([200, 201]).toContain(ok.status);
    expect(((await ok.json()) as { data: Schedule }).data.code).toMatch(/^PPM-\d{3}$/);
  });

  it('cannot schedule maintenance on a decommissioned asset (400)', async () => {
    const owner = await h.token(OWNER);
    let asset = await newAsset(owner, 'Scrapped unit');
    await h.call(`/assets/${asset.id}/decommission`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(asset.version) } });
    const res = await h.call('/maintenance/schedules', {
      tok: owner, org: ACME, method: 'POST',
      body: { assetId: asset.id, title: 'Too late', frequencyDays: 30, firstDue: dateIn(1) },
    });
    expect(res.status).toBe(400);
  });

  it('a PPM run generates a due work order and advances the schedule; a second run does not duplicate', async () => {
    const owner = await h.token(OWNER);
    const asset = await newAsset(owner, 'Lift PPM-run');
    const sched = await newDueSchedule(owner, asset.id, 'Annual lift inspection');

    const run1 = await h.call('/maintenance/run', { tok: owner, org: ACME, method: 'POST' });
    expect(run1.status).toBe(201);
    const created = ((await run1.json()) as { data: { created: WorkOrder[] } }).data.created;
    const mine = created.filter((w) => w.schedule_id === sched.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].code).toMatch(/^WO-\d{3}$/);
    expect(mine[0].status).toBe('open');

    // The schedule's next_due has advanced a year — a second run no longer picks it up.
    const after = ((await h.call(`/maintenance/schedules/${sched.id}`, { tok: owner, org: ACME }).then((r) => r.json())) as { data: { schedule: Schedule } }).data.schedule;
    expect(after.next_due > sched.next_due).toBe(true);
    const run2 = await h.call('/maintenance/run', { tok: owner, org: ACME, method: 'POST' });
    const created2 = ((await run2.json()) as { data: { created: WorkOrder[] } }).data.created;
    expect(created2.filter((w) => w.schedule_id === sched.id)).toHaveLength(0);
  });

  it('a work order walks open → completed → verified, with maker-checker and a permission gate', async () => {
    const owner = await h.token(OWNER);
    const engineer = await h.token(ENGINEER);
    const asset = await newAsset(owner, 'Pump PPM-lifecycle');
    const sched = await newDueSchedule(owner, asset.id, 'Pump greasing');
    const created = ((await h.call('/maintenance/run', { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as { data: { created: WorkOrder[] } }).data.created;
    let wo = created.find((w) => w.schedule_id === sched.id)!;

    // The engineer (maintenance:perform) completes it.
    const done = await h.call(`/maintenance/work-orders/${wo.id}/complete`, {
      tok: engineer, org: ACME, method: 'POST', body: { notes: 'Greased bearings, checked alignment' }, headers: { 'if-match': String(wo.version) },
    });
    expect(done.status).toBe(201);
    wo = ((await done.json()) as { data: WorkOrder }).data;
    expect(wo.status).toBe('completed');

    // The engineer lacks maintenance:verify → cannot sign off.
    expect((await h.call(`/maintenance/work-orders/${wo.id}/verify`, { tok: engineer, org: ACME, method: 'POST', headers: { 'if-match': String(wo.version) } })).status).toBe(403);

    // The owner (maintenance:verify), a different person from the engineer, verifies it.
    const verified = await h.call(`/maintenance/work-orders/${wo.id}/verify`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(wo.version) } });
    expect(verified.status).toBe(201);
    expect(((await verified.json()) as { data: WorkOrder }).data.status).toBe('verified');
  });

  it('maker-checker: whoever completed a work order cannot also verify it (403)', async () => {
    const owner = await h.token(OWNER);
    const asset = await newAsset(owner, 'Panel PPM-maker');
    const sched = await newDueSchedule(owner, asset.id, 'Panel thermography');
    const created = ((await h.call('/maintenance/run', { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as { data: { created: WorkOrder[] } }).data.created;
    let wo = created.find((w) => w.schedule_id === sched.id)!;

    // Owner completes it directly…
    wo = ((await h.call(`/maintenance/work-orders/${wo.id}/complete`, {
      tok: owner, org: ACME, method: 'POST', body: { notes: 'Scanned, no hotspots' }, headers: { 'if-match': String(wo.version) },
    }).then((r) => r.json())) as { data: WorkOrder }).data;
    // …and the same owner cannot verify their own work.
    expect((await h.call(`/maintenance/work-orders/${wo.id}/verify`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(wo.version) } })).status).toBe(403);
  });

  it('compliance analytics reports open / overdue work orders', async () => {
    const owner = await h.token(OWNER);
    const asset = await newAsset(owner, 'Chiller compliance');
    await newDueSchedule(owner, asset.id, 'Chiller PPM'); // due yesterday
    await h.call('/maintenance/run', { tok: owner, org: ACME, method: 'POST' }); // materialises a due (overdue) work order

    interface Compliance {
      total: number; open: number; done: number; cancelled: number;
      overdue: number; dueSoon: number; completionRate: number | null; onTimeRate: number | null;
      byStatus: { open: number; completed: number; verified: number; cancelled: number };
    }
    const res = await h.call(`/maintenance/work-orders/compliance?assetId=${asset.id}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const c = ((await res.json()) as { data: Compliance }).data;
    expect(c.total).toBeGreaterThanOrEqual(1);
    expect(c.open).toBeGreaterThanOrEqual(1);
    expect(c.overdue).toBeGreaterThanOrEqual(1); // the run's order was due yesterday
    expect(c.completionRate === null || (c.completionRate >= 0 && c.completionRate <= 100)).toBe(true);

    // maintenance:read gates it — a client is refused.
    expect((await h.call('/maintenance/work-orders/compliance', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('isolates tenants — another org never sees this org’s schedules [§15.17]', async () => {
    const owner = await h.token(OWNER);
    const asset = await newAsset(owner, 'Isolated PPM');
    await newDueSchedule(owner, asset.id, 'Secret schedule');
    const other = await h.call('/maintenance/schedules?assetId=' + asset.id, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: Schedule[] }).data).toHaveLength(0);
  });
});
