/**
 * HTTP e2e for the unified approval engine: configurable workflows, single/multi-
 * step sequential approvals, amount thresholds, maker-checker / no self-approval,
 * approvals inbox, reject/revise, and cross-tenant isolation (§17 / §23).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Detail {
  request: { id: string; state: string; version: number };
  steps: { step_index: number; state: string; approver_ref: string }[];
}

d('HTTP e2e — approval engine', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
    const owner = await h.token(OWNER);
    // single-step: owner approves
    await wf(owner, 'exp-simple', [{ approverType: 'role', approverRef: 'OrganizationOwner' }]);
    // tiered: engineer always; owner only when amount >= 100000
    await wf(owner, 'exp-tiered', [
      { approverType: 'role', approverRef: 'SiteEngineer' },
      { approverType: 'role', approverRef: 'OrganizationOwner', minAmount: 100000 },
    ]);
    // self-approval probe: approver is the SiteEngineer role
    await wf(owner, 'eng-only', [{ approverType: 'role', approverRef: 'SiteEngineer' }]);
  });
  afterAll(async () => {
    await h?.close();
  });

  async function wf(tok: string, key: string, steps: object[]) {
    return h.call('/approvals/workflows', { tok, org: ACME, method: 'POST', body: { key, steps } });
  }
  async function createReq(tok: string, workflowKey: string, amount?: number): Promise<Detail> {
    const res = await h.call('/approvals/requests', {
      tok, org: ACME, method: 'POST',
      body: { workflowKey, resourceType: 'expense', resourceId: randomUUID(), amount },
    });
    expect([200, 201]).toContain(res.status);
    return ((await res.json()) as { data: Detail }).data;
  }
  async function act(tok: string, id: string, action: string) {
    return h.call(`/approvals/requests/${id}/act`, { tok, org: ACME, method: 'POST', body: { action } });
  }
  async function inboxIds(tok: string): Promise<string[]> {
    const res = await h.call('/approvals/inbox', { tok, org: ACME });
    return ((await res.json()) as { data: { request: { id: string } }[] }).data.map((x) => x.request.id);
  }

  it('only workflow:manage can define workflows', async () => {
    const eng = await wf(await h.token(ENGINEER), 'nope', [{ approverType: 'role', approverRef: 'OrganizationOwner' }]);
    expect(eng.status).toBe(403);
  });

  it('single-step: inbox routing, non-approver blocked, maker-checker, owner approves', async () => {
    const worker = await h.token(WORKER);
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);
    const det = await createReq(worker, 'exp-simple', 500);
    expect(det.request.state).toBe('pending');
    expect(det.steps).toHaveLength(1);

    expect(await inboxIds(owner)).toContain(det.request.id); // owner is approver
    expect(await inboxIds(eng)).not.toContain(det.request.id); // engineer is not

    expect((await act(eng, det.request.id, 'approve')).status).toBe(403); // not approver
    expect((await act(worker, det.request.id, 'approve')).status).toBe(403); // maker

    const ok = await act(owner, det.request.id, 'approve');
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { data: Detail }).data.request.state).toBe('approved');

    // no further action once decided
    expect((await act(owner, det.request.id, 'approve')).status).toBe(409);
  });

  it('amount threshold: small request needs one step; large needs two (sequential)', async () => {
    const worker = await h.token(WORKER);
    const owner = await h.token(OWNER);
    const eng = await h.token(ENGINEER);

    // small — only the SiteEngineer step
    const small = await createReq(worker, 'exp-tiered', 50000);
    expect(small.steps).toHaveLength(1);
    const a1 = await act(eng, small.request.id, 'approve');
    expect(((await a1.json()) as { data: Detail }).data.request.state).toBe('approved');

    // large — both steps, sequential
    const large = await createReq(worker, 'exp-tiered', 200000);
    expect(large.steps).toHaveLength(2);
    expect(await inboxIds(owner)).not.toContain(large.request.id); // owner is step 2, not yet current
    const s1 = await act(eng, large.request.id, 'approve');
    expect(((await s1.json()) as { data: Detail }).data.request.state).toBe('pending'); // step 2 remains
    expect(await inboxIds(owner)).toContain(large.request.id); // now owner's turn
    const s2 = await act(owner, large.request.id, 'approve');
    expect(((await s2.json()) as { data: Detail }).data.request.state).toBe('approved');
  });

  it('reject and revise transitions', async () => {
    const worker = await h.token(WORKER);
    const owner = await h.token(OWNER);

    const r1 = await createReq(worker, 'exp-simple', 500);
    const rej = await act(owner, r1.request.id, 'reject');
    expect(((await rej.json()) as { data: Detail }).data.request.state).toBe('rejected');

    const r2 = await createReq(worker, 'exp-simple', 500);
    const rev = await act(owner, r2.request.id, 'revise');
    expect(((await rev.json()) as { data: Detail }).data.request.state).toBe('revision');
  });

  it('no self-approval even when the maker holds the approver role (§17)', async () => {
    const eng = await h.token(ENGINEER);
    // engineer is the maker AND a SiteEngineer (the step approver)
    const det = await createReq(eng, 'eng-only', 100);
    const res = await act(eng, det.request.id, 'approve');
    expect(res.status).toBe(403);
  });

  it('approval analytics rolls up the pending queue, pending value and per-workflow backlog', async () => {
    const worker = await h.token(WORKER);
    const owner = await h.token(OWNER);
    // A pending request worth 777 and one that gets approved.
    await createReq(worker, 'exp-simple', 777); // routes to owner, stays pending
    const toApprove = await createReq(worker, 'exp-simple', 1000);
    expect((await act(owner, toApprove.request.id, 'approve')).status).toBe(201);

    interface Analytics {
      total: number;
      byState: { pending: number; approved: number; rejected: number };
      pendingValue: number;
      byWorkflow: { workflow_key: string; pending: number; total: number }[];
    }
    const res = await h.call('/approvals/analytics', { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.byState.pending).toBeGreaterThanOrEqual(1);
    expect(a.byState.approved).toBeGreaterThanOrEqual(1);
    expect(a.pendingValue).toBeGreaterThanOrEqual(777);
    expect(a.byWorkflow.some((w) => w.workflow_key === 'exp-simple')).toBe(true);

    // approval:read gates it — a client is refused.
    expect((await h.call('/approvals/analytics', { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s approval requests [§15.17]', async () => {
    const det = await createReq(await h.token(WORKER), 'exp-simple', 500);
    const res = await h.call(`/approvals/requests/${det.request.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(404);
  });
});
