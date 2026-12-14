/**
 * HTTP e2e for non-conformance reports (phase 3, quality). Against a real
 * database through the restricted runtime role:
 *   • an engineer raises an NCR (auto NCR-NNN) and drives it open → in_progress
 *     → resolved, which requires a disposition + corrective action;
 *   • verification is maker-checker — needs ncr:verify (the engineer lacks it)
 *     and the raiser may not verify their own NCR; the owner verifies & closes;
 *   • an invalid status jump is rejected by the state machine;
 *   • optimistic concurrency (If-Match) and cross-tenant isolation.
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

const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

interface Ncr { id: string; number: string; status: string; disposition: string | null; raised_by: string | null; verified_by: string | null; version: number }

d('HTTP e2e — NCRs', () => {
  let h: E2EHarness;

  beforeAll(async () => {
    h = await createHarness();
    // Enrol the Owner on the seeded project (the seed leaves them off it as a
    // non-member control); project-scoped writes require membership.
    await h.call(`/projects/${PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterAll(async () => { await h?.close(); });

  async function raise(tok: string, body: Record<string, unknown> = {}): Promise<Ncr> {
    return ((await (await h.call('/ncrs', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title: 'Honeycombing in slab', description: 'Concrete voids below spec', ...body } })).json()) as { data: Ncr }).data;
  }
  async function patch(tok: string, id: string, version: number, body: Record<string, unknown>) {
    return h.call(`/ncrs/${id}`, { tok, org: ACME, method: 'PATCH', body, headers: { 'if-match': String(version) } });
  }
  const read = async (res: Response) => ((await res.json()) as { data: Ncr }).data;

  it('raises an NCR and drives it to resolved (disposition + corrective action required)', async () => {
    const eng = await h.token(ENGINEER);
    let ncr = await raise(eng, { severity: 'major', source: 'inspection' });
    expect(ncr.number).toMatch(/^NCR-\d{3}$/);
    expect(ncr.status).toBe('open');

    ncr = await read(await patch(eng, ncr.id, ncr.version, { status: 'in_progress' }));
    expect(ncr.status).toBe('in_progress');

    // Resolving without a disposition is refused.
    expect((await patch(eng, ncr.id, ncr.version, { status: 'resolved', correctiveAction: 'Break out & recast' })).status).toBe(400);

    ncr = await read(await patch(eng, ncr.id, ncr.version, { status: 'resolved', disposition: 'rework', correctiveAction: 'Break out & recast', rootCause: 'Poor vibration' }));
    expect(ncr.status).toBe('resolved');
    expect(ncr.disposition).toBe('rework');
  });

  it('verification is maker-checker and needs ncr:verify; the owner verifies & closes', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let ncr = await raise(eng);
    ncr = await read(await patch(eng, ncr.id, ncr.version, { status: 'in_progress' }));
    ncr = await read(await patch(eng, ncr.id, ncr.version, { status: 'resolved', disposition: 'repair', correctiveAction: 'Epoxy injection' }));

    // Engineer lacks ncr:verify.
    expect((await patch(eng, ncr.id, ncr.version, { status: 'verified' })).status).toBe(403);
    // Owner holds it and did not raise this NCR → may verify.
    ncr = await read(await patch(owner, ncr.id, ncr.version, { status: 'verified' }));
    expect(ncr.status).toBe('verified');
    expect(ncr.verified_by).toBe(OWNER);

    ncr = await read(await patch(owner, ncr.id, ncr.version, { status: 'closed' }));
    expect(ncr.status).toBe('closed');
  });

  it('the raiser cannot verify their own NCR even with the permission', async () => {
    // Owner raises, resolves, then tries to verify their own → blocked.
    const owner = await h.token(OWNER);
    let ncr = await raise(owner);
    ncr = await read(await patch(owner, ncr.id, ncr.version, { status: 'in_progress' }));
    ncr = await read(await patch(owner, ncr.id, ncr.version, { status: 'resolved', disposition: 'use_as_is', correctiveAction: 'Concession accepted' }));
    expect((await patch(owner, ncr.id, ncr.version, { status: 'verified' })).status).toBe(403);
  });

  it('rejects an invalid status jump and a stale If-Match', async () => {
    const eng = await h.token(ENGINEER);
    const ncr = await raise(eng);
    expect((await patch(eng, ncr.id, ncr.version, { status: 'verified' })).status).toBe(400); // open → verified not allowed
    expect((await patch(eng, ncr.id, ncr.version, { status: 'in_progress' })).status).toBe(200);
    expect((await patch(eng, ncr.id, ncr.version, { status: 'in_progress' })).status).toBe(409); // stale version
  });

  it('the close-out worklist carries overdue NCRs, scopes to the assignee, and excludes on-track ones', async () => {
    const eng = await h.token(ENGINEER);

    interface WorklistItem { id: string; number: string; state: string; dueDate: string; daysRemaining: number; assigneeId: string | null }
    const worklist = async (q: string) =>
      ((await (await h.call(`/ncrs/close-due${q}`, { tok: eng, org: ACME })).json()) as { data: WorklistItem[] }).data;

    // Overdue (due yesterday), assigned to the engineer; and a future one.
    const overdue = await raise(eng, { assigneeId: ENGINEER, dueDate: dayFromNow(-2) });
    const future = await raise(eng, { assigneeId: ENGINEER, dueDate: dayFromNow(20) });

    const all = await worklist(`?projectId=${PROJECT}`);
    const mineOverdue = all.find((i) => i.id === overdue.id);
    expect(mineOverdue?.state).toBe('overdue');
    expect(mineOverdue?.daysRemaining).toBeLessThan(0);
    expect(all.some((i) => i.id === future.id)).toBe(false); // on_track → excluded

    // scope=mine keeps the engineer's overdue NCR (assignee === caller).
    const mine = await worklist(`?projectId=${PROJECT}&scope=mine`);
    expect(mine.some((i) => i.id === overdue.id)).toBe(true);

    // A client without ncr:read cannot reach the worklist.
    expect((await h.call(`/ncrs/close-due?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s NCRs [§15.17]', async () => {
    const eng = await h.token(ENGINEER);
    await raise(eng);
    const res = await h.call(`/ncrs?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Ncr[] }).data).toHaveLength(0);
  });
});
