/**
 * HTTP e2e for the scheduled-jobs runner (phase 7). Against a real database
 * through the restricted runtime role:
 *   • jobs:manage gates configuration & listing, jobs:run gates the tick
 *     (engineer & client refused);
 *   • a tick claims every due job, dispatches each to its handler (PPM run
 *     materialises a due work order; the alerts sweep notifies), records a
 *     run-log row and the job's last status, and advances next_run_at;
 *   • the claim is idempotent — an immediate second tick runs nothing.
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

interface Job { kind: string; enabled: boolean; next_run_at: string; last_status: string | null }
interface TickResult { kind: string; status: string; detail: Record<string, unknown> | null }
interface Tick { ran: number; results: TickResult[] }

d('HTTP e2e — scheduled jobs runner', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const upsert = (tok: string, body: object) => h.call('/scheduled-jobs', { tok, org: ACME, method: 'PUT', body });
  const tick = (tok: string) => h.call('/scheduled-jobs/tick', { tok, org: ACME, method: 'POST' });

  it('gates configuration and the tick by permission', async () => {
    expect((await h.call('/scheduled-jobs', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    expect((await upsert(await h.token(CLIENT), { kind: 'ppm_run' })).status).toBe(403);
    expect((await tick(await h.token(ENGINEER))).status).toBe(403);
  });

  it('ticks: claims due jobs, runs their handlers, logs, advances, and is idempotent', async () => {
    const owner = await h.token(OWNER);

    // Data for the handlers: an asset with a warranty expiring soon + an overdue schedule.
    const asset = ((await h.call('/assets', {
      tok: owner, org: ACME, method: 'POST',
      body: { projectId: PROJECT, name: 'Jobs chiller', category: 'hvac', warrantyStart: dateIn(-300), warrantyEnd: dateIn(30) },
    }).then((r) => r.json())) as { data: { id: string } }).data;
    await h.call('/maintenance/schedules', {
      tok: owner, org: ACME, method: 'POST', body: { assetId: asset.id, title: 'Overdue PPM', frequencyDays: 365, firstDue: dateIn(-1) },
    });

    // Configure both jobs (next_run_at defaults to now → immediately due).
    expect([200, 201]).toContain((await upsert(owner, { kind: 'ppm_run', frequencyHours: 24 })).status);
    expect([200, 201]).toContain((await upsert(owner, { kind: 'portfolio_alerts', frequencyHours: 24 })).status);

    const first = ((await tick(owner).then((r) => r.json())) as { data: Tick }).data;
    expect(first.ran).toBe(2);
    const ppm = first.results.find((r) => r.kind === 'ppm_run')!;
    expect(ppm.status).toBe('success');
    expect(Number(ppm.detail?.created)).toBeGreaterThanOrEqual(1); // the overdue schedule produced a work order
    const al = first.results.find((r) => r.kind === 'portfolio_alerts')!;
    expect(al.status).toBe('success');
    expect(Number(al.detail?.notificationsCreated)).toBeGreaterThanOrEqual(1); // warranty alert to the owner

    // Jobs now show success and a future next_run_at; the run log has entries.
    const view = ((await h.call('/scheduled-jobs', { tok: owner, org: ACME }).then((r) => r.json())) as {
      data: { jobs: Job[]; recentRuns: { kind: string; status: string }[] };
    }).data;
    expect(view.jobs.every((j) => j.last_status === 'success')).toBe(true);
    expect(view.jobs.every((j) => new Date(j.next_run_at).getTime() > Date.now())).toBe(true);
    expect(view.recentRuns.length).toBeGreaterThanOrEqual(2);

    // Immediate re-tick: nothing is due (the claim advanced next_run_at).
    const second = ((await tick(owner).then((r) => r.json())) as { data: Tick }).data;
    expect(second.ran).toBe(0);
  });
});
