/**
 * HTTP e2e for attendance: GPS check-in/out, geofence evidence, no-GPS exception
 * workflow, permission scoping (§15.4/§15.5), and cross-tenant isolation.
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
const SITE = 'aaaa0004-0000-0000-0000-000000000001';
const INSIDE = { lat: 17.385, lng: 78.4867 };
const OUTSIDE = { lat: 0, lng: 0 };

interface Rec {
  id: string;
  status: string;
  within_geofence: boolean | null;
  gps_exception: boolean;
  check_out_at: string | null;
  project_id: string;
}

d('HTTP e2e — attendance', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function checkIn(tok: string, body: object) {
    return h.call('/attendance/check-in', { tok, org: ACME, method: 'POST', body });
  }
  async function checkOut(tok: string) {
    return h.call('/attendance/check-out', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT } });
  }

  it('a client (no attendance:create) cannot check in (403) [§15.5]', async () => {
    const res = await checkIn(await h.token(CLIENT), { projectId: PROJECT, siteId: SITE, ...INSIDE });
    expect(res.status).toBe(403);
  });

  it('engineer checks in INSIDE the geofence (within=true), sees it, cannot double check-in, checks out', async () => {
    const tok = await h.token(ENGINEER);

    const ci = await checkIn(tok, { projectId: PROJECT, siteId: SITE, ...INSIDE });
    expect([200, 201]).toContain(ci.status);
    const rec = ((await ci.json()) as { data: Rec }).data;
    expect(rec.status).toBe('checked_in');
    expect(rec.within_geofence).toBe(true);

    const mine = await h.call('/attendance/me', { tok, org: ACME });
    const list = ((await mine.json()) as { data: Rec[] }).data;
    expect(list.some((r) => r.status === 'checked_in')).toBe(true);

    const dup = await checkIn(tok, { projectId: PROJECT, siteId: SITE, ...INSIDE });
    expect(dup.status).toBe(409);

    const co = await checkOut(tok);
    expect([200, 201]).toContain(co.status);
    expect(((await co.json()) as { data: Rec }).data.check_out_at).toBeTruthy();
  });

  it('engineer check-in OUTSIDE the geofence records within=false', async () => {
    const tok = await h.token(ENGINEER);
    const ci = await checkIn(tok, { projectId: PROJECT, siteId: SITE, ...OUTSIDE });
    const rec = ((await ci.json()) as { data: Rec }).data;
    expect(rec.within_geofence).toBe(false);
    await checkOut(tok);
  });

  it('no-GPS exception requires a reason, then records within=null (§ exception workflow)', async () => {
    const tok = await h.token(ENGINEER);
    const bad = await checkIn(tok, { projectId: PROJECT, gpsException: true });
    expect(bad.status).toBe(400);

    const ok = await checkIn(tok, {
      projectId: PROJECT,
      gpsException: true,
      exceptionReason: 'No signal in basement',
    });
    expect([200, 201]).toContain(ok.status);
    const rec = ((await ok.json()) as { data: Rec }).data;
    expect(rec.gps_exception).toBe(true);
    expect(rec.within_geofence).toBeNull();
    await checkOut(tok);
  });

  it('check-out with no open record returns 404', async () => {
    const res = await checkOut(await h.token(ENGINEER)); // already checked out above
    expect(res.status).toBe(404);
  });

  it('admin sees org attendance; another tenant sees none of it [§15.17]', async () => {
    const ownerList = await h.call('/attendance', { tok: await h.token(OWNER), org: ACME });
    expect(ownerList.status).toBe(200);
    const recs = ((await ownerList.json()) as { data: Rec[] }).data;
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.every((r) => r.project_id === PROJECT)).toBe(true);

    const globexList = await h.call('/attendance', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    const globexRecs = ((await globexList.json()) as { data: Rec[] }).data;
    expect(globexRecs.some((r) => r.project_id === PROJECT)).toBe(false);
  });

  it('a worker without attendance:administer cannot list org attendance (403) [§15.5]', async () => {
    const res = await h.call('/attendance', { tok: await h.token(ENGINEER), org: ACME });
    expect(res.status).toBe(403);
  });

  it('labour analytics rolls up headcount, shifts and hours (attendance:administer)', async () => {
    const owner = await h.token(OWNER);
    // A completed shift today so there is at least one worker and some hours.
    await checkIn(owner, { projectId: PROJECT, siteId: SITE, ...INSIDE });
    await checkOut(owner);

    interface DayLabour { date: string; workers: number; shifts: number; hours: number }
    interface Analytics {
      windowStart: string; windowDays: number;
      totalShifts: number; uniqueWorkers: number; completedShifts: number; openShifts: number;
      totalHours: number; avgShiftHours: number | null; gpsExceptions: number; byDay: DayLabour[];
    }
    const res = await h.call(`/attendance/analytics?projectId=${PROJECT}&days=7`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.windowDays).toBe(7);
    expect(a.totalShifts).toBeGreaterThanOrEqual(1);
    expect(a.uniqueWorkers).toBeGreaterThanOrEqual(1);
    expect(a.totalHours).toBeGreaterThanOrEqual(0);
    expect(a.byDay.length).toBeGreaterThanOrEqual(1);

    // attendance:administer gates it — an engineer is refused.
    expect((await h.call('/attendance/analytics', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
  });
});
