/**
 * HTTP e2e for the retention sweep (phase 7). Against a real database through
 * the restricted runtime role:
 *   • retention:run gates the sweep — a SiteEngineer is refused, an Owner runs
 *     it and gets a per-table pruned-count summary (all numbers);
 *   • the sweep can be scheduled on the jobs runner (kind retention_sweep is
 *     accepted by the widened constraint) and a tick runs it;
 *   • retention:run also gates reading & writing the per-org horizons (0057);
 *     the effective policy starts at the code defaults and a PUT persists;
 *   • it is tenant-scoped (runs in the caller's org only).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';

interface Summary { apiKeyUsage: number; webhookDeliveries: number; jobRuns: number }
interface Settings { apiKeyUsageDays: number; webhookDeliveryDays: number; jobRunDays: number; defaults: { apiKeyUsageDays: number } }

d('HTTP e2e — retention sweep', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('is Owner-gated and returns a pruned-count summary', async () => {
    const owner = await h.token(OWNER);

    // retention:run gates it — a SiteEngineer cannot.
    expect((await h.call('/retention/run', { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);

    const res = await h.call('/retention/run', { tok: owner, org: ACME, method: 'POST' });
    expect(res.status).toBe(201);
    const sum = await json<Summary>(res);
    for (const k of ['apiKeyUsage', 'webhookDeliveries', 'jobRuns'] as const) {
      expect(typeof sum[k]).toBe('number');
      expect(sum[k]).toBeGreaterThanOrEqual(0);
    }
  });

  it('reads and writes the per-org retention horizons (retention:run gated)', async () => {
    const owner = await h.token(OWNER);

    // A SiteEngineer cannot read or write the settings.
    expect((await h.call('/retention/settings', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    expect((await h.call('/retention/settings', {
      tok: await h.token(ENGINEER), org: ACME, method: 'PUT', body: { jobRunDays: 10 },
    })).status).toBe(403);

    // With no row yet the effective policy is the code defaults.
    const before = await json<Settings>(await h.call('/retention/settings', { tok: owner, org: ACME }));
    expect(before.apiKeyUsageDays).toBe(before.defaults.apiKeyUsageDays);
    expect(before.apiKeyUsageDays).toBe(7);

    // A partial PUT changes one horizon and leaves the rest at their current value.
    const updated = await json<Settings>(await h.call('/retention/settings', {
      tok: owner, org: ACME, method: 'PUT', body: { apiKeyUsageDays: 14 },
    }));
    expect(updated.apiKeyUsageDays).toBe(14);
    expect(updated.webhookDeliveryDays).toBe(30); // untouched default

    // An out-of-bounds value is rejected by validation.
    expect((await h.call('/retention/settings', {
      tok: owner, org: ACME, method: 'PUT', body: { jobRunDays: 99999 },
    })).status).toBe(400);

    // The change persists.
    const after = await json<Settings>(await h.call('/retention/settings', { tok: owner, org: ACME }));
    expect(after.apiKeyUsageDays).toBe(14);
  });

  it('can be scheduled and run via the jobs runner', async () => {
    const owner = await h.token(OWNER);

    // The widened kind constraint accepts retention_sweep.
    const upsert = await h.call('/scheduled-jobs', {
      tok: owner, org: ACME, method: 'PUT', body: { kind: 'retention_sweep', enabled: true, frequencyHours: 24 },
    });
    expect(upsert.status).toBe(200);

    // A tick runs every due job, including the retention sweep, and logs it.
    const tick = await json<{ ran: number; results: Array<{ kind: string; status: string }> }>(
      await h.call('/scheduled-jobs/tick', { tok: owner, org: ACME, method: 'POST' }),
    );
    const sweep = tick.results.find((r) => r.kind === 'retention_sweep');
    expect(sweep?.status).toBe('success');
  });
});
