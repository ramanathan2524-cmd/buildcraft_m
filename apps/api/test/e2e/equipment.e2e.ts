/**
 * HTTP e2e for the equipment / plant register (phase 4). Against a real database
 * through the restricted runtime role:
 *   • register equipment (auto EQP-NNN), then drive the state machine
 *     available → assigned → released → maintenance → returned → retired;
 *   • an invalid transition (release when not assigned) is rejected, and the
 *     assign/project invariant holds;
 *   • usage/maintenance logs append; optimistic concurrency (If-Match);
 *   • registering needs equipment:manage (the engineer lacks it) while assigning
 *     needs equipment:assign (the engineer has it);
 *   • cross-tenant isolation.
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

interface Equipment { id: string; code: string; status: string; current_project_id: string | null; version: number }
interface Log { id: string; log_type: string; hours: string }
interface Detail { equipment: Equipment; logs: Log[] }

d('HTTP e2e — equipment register', () => {
  let h: E2EHarness;

  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const register = async (tok: string, body: Record<string, unknown> = {}) =>
    h.call('/equipment', { tok, org: ACME, method: 'POST', body: { name: 'Excavator 320', category: 'excavator', ...body } });
  const act = (tok: string, id: string, action: string, version: number, body?: object) =>
    h.call(`/equipment/${id}/${action}`, { tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) } });
  const detail = async (tok: string, id: string): Promise<Detail> =>
    ((await (await h.call(`/equipment/${id}`, { tok, org: ACME })).json()) as { data: Detail }).data;

  it('registering needs equipment:manage — the engineer is refused, the owner may', async () => {
    expect((await register(await h.token(ENGINEER))).status).toBe(403);
    const res = await register(await h.token(OWNER));
    expect(res.status).toBe(201);
    const eq = ((await res.json()) as { data: Equipment }).data;
    expect(eq.code).toMatch(/^EQP-\d{3}$/);
    expect(eq.status).toBe('available');
  });

  it('drives the full state machine with the assign/project invariant', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    let eq = ((await (await register(owner, { name: 'Tower crane' })).json()) as { data: Equipment }).data;

    // Engineer (equipment:assign) assigns to a project.
    eq = ((await (await act(eng, eq.id, 'assign', eq.version, { projectId: PROJECT })).json()) as { data: Equipment }).data;
    expect(eq.status).toBe('assigned');
    expect(eq.current_project_id).toBe(PROJECT);

    // Release → available, project cleared.
    eq = ((await (await act(eng, eq.id, 'release', eq.version)).json()) as { data: Equipment }).data;
    expect(eq.status).toBe('available');
    expect(eq.current_project_id).toBeNull();

    // Maintenance → return.
    eq = ((await (await act(eng, eq.id, 'maintenance', eq.version)).json()) as { data: Equipment }).data;
    expect(eq.status).toBe('maintenance');
    eq = ((await (await act(eng, eq.id, 'return', eq.version)).json()) as { data: Equipment }).data;
    expect(eq.status).toBe('available');

    // Retire (owner — equipment:manage).
    expect((await act(eng, eq.id, 'retire', eq.version)).status).toBe(403); // engineer lacks manage
    eq = ((await (await act(owner, eq.id, 'retire', eq.version)).json()) as { data: Equipment }).data;
    expect(eq.status).toBe('retired');
  });

  it('rejects an invalid transition and a stale If-Match', async () => {
    const owner = await h.token(OWNER);
    const eq = ((await (await register(owner, { name: 'Dumper' })).json()) as { data: Equipment }).data;
    expect((await act(owner, eq.id, 'release', eq.version)).status).toBe(400); // not assigned
    expect((await act(owner, eq.id, 'maintenance', eq.version)).status).toBe(201);
    expect((await act(owner, eq.id, 'maintenance', eq.version)).status).toBe(409); // stale version
  });

  it('appends usage and maintenance logs', async () => {
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    let eq = ((await (await register(owner, { name: 'Generator 50kVA' })).json()) as { data: Equipment }).data;
    eq = ((await (await act(eng, eq.id, 'assign', eq.version, { projectId: PROJECT })).json()) as { data: Equipment }).data;
    // Engineer logs usage (project defaults to the assigned one).
    expect((await h.call(`/equipment/${eq.id}/logs`, { tok: eng, org: ACME, method: 'POST', body: { logType: 'usage', hours: 8 } })).status).toBe(201);
    expect((await h.call(`/equipment/${eq.id}/logs`, { tok: eng, org: ACME, method: 'POST', body: { logType: 'breakdown', note: 'Overheating', cost: 1200 } })).status).toBe(201);
    const det = await detail(eng, eq.id);
    expect(det.logs.length).toBeGreaterThanOrEqual(2);
    expect(det.logs.some((l) => l.log_type === 'usage' && Number(l.hours) === 8)).toBe(true);
  });

  it('analytics reports the fleet status mix, utilisation and log rollup', async () => {
    const owner = await h.token(OWNER);

    interface Stat { count: number; hours: number; cost: number }
    interface Analytics {
      fleet: { total: number; operational: number; byStatus: Record<string, number>; utilizationRate: number | null; maintenanceRate: number | null; assignedDailyRate: number };
      logs: { byType: { usage: Stat; maintenance: Stat; breakdown: Stat; transfer: Stat }; totalHours: number; totalCost: number };
    }
    const analytics = async (tok: string): Promise<Analytics> =>
      ((await (await h.call('/equipment/analytics', { tok, org: ACME })).json()) as { data: Analytics }).data;

    // Register a fresh unit, log usage + a costed breakdown against it.
    const eq = ((await (await register(owner, { name: 'Analytics loader', dailyRate: 500 })).json()) as { data: Equipment }).data;
    await h.call(`/equipment/${eq.id}/logs`, { tok: owner, org: ACME, method: 'POST', body: { logType: 'usage', hours: 6 } });
    await h.call(`/equipment/${eq.id}/logs`, { tok: owner, org: ACME, method: 'POST', body: { logType: 'breakdown', cost: 750 } });

    const a = await analytics(owner);
    expect(a.fleet.total).toBeGreaterThanOrEqual(1);
    expect(a.fleet.byStatus.available).toBeGreaterThanOrEqual(1);
    expect(a.logs.byType.usage.hours).toBeGreaterThanOrEqual(6);
    expect(a.logs.byType.breakdown.cost).toBeGreaterThanOrEqual(750);
    expect(a.logs.totalCost).toBeGreaterThanOrEqual(750);
    // utilisation/maintenance are either a 0–100 percent or null (no ready/operational fleet).
    expect(a.fleet.utilizationRate === null || (a.fleet.utilizationRate >= 0 && a.fleet.utilizationRate <= 100)).toBe(true);

    // equipment:read gates it — a client is refused.
    expect((await h.call('/equipment/analytics', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s equipment [§15.17]', async () => {
    const owner = await h.token(OWNER);
    await register(owner, { name: 'Private roller' });
    const res = await h.call('/equipment', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Equipment[] }).data).toHaveLength(0);
  });
});
