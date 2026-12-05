/**
 * HTTP e2e for time-off / leave (phase 7). Against a real database through the
 * restricted runtime role:
 *   • leave:approve gates type management; a Worker (leave:request) can list
 *     types and raise a request but not approve;
 *   • a request computes working days (> 0) and is pending; it overlaps-guards
 *     a second live request (409);
 *   • approval is maker-checker — the Owner cannot approve their OWN request
 *     (403) but can approve the Worker's (If-Match); an approved request lifts
 *     the Worker's balance "used";
 *   • reject needs a note; the requester cancels their own pending request;
 *   • cross-tenant isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface LeaveType { id: string; code: string }
interface Request { id: string; status: string; version: number; working_days: string }
interface Bal { leave_type_id: string; used: number; remaining: number; quota: number }

d('HTTP e2e — time-off / leave', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('requests, approves (maker-checker) and tracks balance', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    // leave:approve gates type management — a Worker cannot create a type.
    expect((await h.call('/leave/types', { tok: worker, org: ACME, method: 'POST', body: { code: 'x', name: 'X' } })).status).toBe(403);

    const type = await json<LeaveType>(await h.call('/leave/types', {
      tok: owner, org: ACME, method: 'POST', body: { code: 'annual', name: 'Annual leave', annualQuotaDays: 20 },
    }));

    // The Worker can see types and raise a request.
    const types = await json<LeaveType[]>(await h.call('/leave/types', { tok: worker, org: ACME }));
    expect(types.some((t) => t.id === type.id)).toBe(true);

    const req = await json<Request>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-06-08', endDate: '2026-06-12', reason: 'holiday' },
    }));
    expect(req.status).toBe('pending');
    const workingDays = Number(req.working_days);
    expect(workingDays).toBeGreaterThan(0);

    // An overlapping second request is refused.
    expect((await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-06-10', endDate: '2026-06-15' },
    })).status).toBe(409);

    // The Worker cannot approve (no leave:approve).
    expect((await h.call(`/leave/requests/${req.id}/approve`, {
      tok: worker, org: ACME, method: 'POST', headers: { 'if-match': String(req.version) },
    })).status).toBe(403);

    // Maker-checker: the Owner cannot approve their OWN request.
    const ownReq = await json<Request>(await h.call('/leave/requests', {
      tok: owner, org: ACME, method: 'POST', body: { leaveTypeId: type.id, startDate: '2026-07-06', endDate: '2026-07-07' },
    }));
    expect((await h.call(`/leave/requests/${ownReq.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(ownReq.version) },
    })).status).toBe(403);

    // The Owner approves the Worker's request.
    const approved = await json<Request>(await h.call(`/leave/requests/${req.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(req.version) },
    }));
    expect(approved.status).toBe('approved');

    // The Worker's balance now shows the approved days used.
    const bal = await json<Bal[]>(await h.call('/leave/balance/mine', { tok: worker, org: ACME }));
    const annual = bal.find((b) => b.leave_type_id === type.id)!;
    expect(annual.quota).toBe(20);
    expect(annual.used).toBe(workingDays);
    expect(annual.remaining).toBe(20 - workingDays);

    // Reject needs a note.
    expect((await h.call(`/leave/requests/${ownReq.id}/reject`, {
      tok: worker, org: ACME, method: 'POST', headers: { 'if-match': String(ownReq.version) }, body: {},
    })).status).toBe(400);

    // The requester cancels their own pending request.
    const cancelled = await json<Request>(await h.call(`/leave/requests/${ownReq.id}/cancel`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(ownReq.version) },
    }));
    expect(cancelled.status).toBe('cancelled');

    // Cross-tenant: Globex's owner sees none of Acme's requests.
    const globexReqs = await json<Request[]>(await h.call('/leave/requests', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX }));
    expect(globexReqs.every((r) => r.id !== req.id)).toBe(true);
  });
});
