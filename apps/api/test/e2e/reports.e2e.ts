/**
 * HTTP e2e for scheduled report snapshots (phase 7). Against a real database
 * through the restricted runtime role:
 *   • portfolio:read gates reading snapshots, portfolio:alerts gates capturing
 *     one (a SiteEngineer can read but not capture; a Worker cannot read);
 *   • capturing persists a durable artifact carrying the portfolio totals, the
 *     lead pipeline and a derived headline, which then lists and reads back;
 *   • the scheduled-jobs runner dispatches a `report_snapshot` job — configuring
 *     the schedule and ticking produces a snapshot with source 'scheduled';
 *   • cross-tenant isolation holds.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Snapshot {
  id: string;
  source: string;
  generated_at: string;
  payload: {
    projects: number;
    totals: Record<string, number>;
    pipeline: { open: number; won: number; lost: number; totalValue: number; totalWeighted: number };
    headline: { attentionItems: number; openDefects: number; pipelineWeighted: number };
  };
}

d('HTTP e2e — report snapshots', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('captures, lists and reads a snapshot, gated by permission', async () => {
    const owner = await h.token(OWNER);

    // A Worker cannot read (no portfolio:read); a SiteEngineer can read but not capture.
    expect((await h.call('/reports/snapshots', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    expect((await h.call('/reports/snapshots', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(200);
    expect((await h.call('/reports/snapshots', { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);

    // The Owner captures a snapshot on demand.
    const snap = await json<Snapshot>(await h.call('/reports/snapshots', { tok: owner, org: ACME, method: 'POST' }));
    expect(snap.source).toBe('manual');
    expect(typeof snap.payload.projects).toBe('number');
    expect(snap.payload.pipeline).toBeTruthy();
    expect(typeof snap.payload.headline.attentionItems).toBe('number');

    // It lists and reads back by id.
    const list = await json<Snapshot[]>(await h.call('/reports/snapshots', { tok: owner, org: ACME }));
    expect(list.some((s) => s.id === snap.id)).toBe(true);
    const got = await json<Snapshot>(await h.call(`/reports/snapshots/${snap.id}`, { tok: owner, org: ACME }));
    expect(got.id).toBe(snap.id);
  });

  it('is produced on a cadence by the scheduled-jobs runner', async () => {
    const owner = await h.token(OWNER);

    // Configure a report_snapshot schedule (due immediately) and tick.
    expect([200, 201]).toContain(
      (await h.call('/scheduled-jobs', { tok: owner, org: ACME, method: 'PUT', body: { kind: 'report_snapshot', enabled: true, frequencyHours: 24 } })).status,
    );
    const tick = await json<{ ran: number; results: { kind: string; status: string }[] }>(
      await h.call('/scheduled-jobs/tick', { tok: owner, org: ACME, method: 'POST' }),
    );
    expect(tick.results.some((r) => r.kind === 'report_snapshot' && r.status === 'success')).toBe(true);

    // A snapshot with source 'scheduled' now exists.
    const list = await json<Snapshot[]>(await h.call('/reports/snapshots', { tok: owner, org: ACME }));
    expect(list.some((s) => s.source === 'scheduled')).toBe(true);
  });

  it('isolates tenants', async () => {
    const snap = await json<Snapshot>(await h.call('/reports/snapshots', { tok: await h.token(OWNER), org: ACME, method: 'POST' }));
    expect((await h.call(`/reports/snapshots/${snap.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });
});
