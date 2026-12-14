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
 *
 * A second case covers the public-holiday calendar (0055): leave:approve gates
 * holiday management, and a weekday holiday inside a request's range drops the
 * stored working-day count by one.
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
interface Request { id: string; status: string; version: number; working_days: string; half_day: boolean }
interface Bal { leave_type_id: string; used: number; remaining: number; quota: number; accrued: number; carried_in: number }
interface Holiday { id: string; holiday_date: string; name: string }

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
    expect(annual.accrued).toBe(20); // 'annual' accrual → full quota available
    expect(annual.carried_in).toBe(0); // no carry-forward configured (cap 0)
    expect(annual.used).toBe(workingDays);
    expect(annual.remaining).toBe(20 - workingDays);

    // Reject needs a note — tested with an approver (owner) on someone else's
    // request. (A worker rejecting would be 403 for lack of leave:approve, which
    // short-circuits before the note validation.)
    const req2 = await json<Request>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST', body: { leaveTypeId: type.id, startDate: '2026-08-10', endDate: '2026-08-11' },
    }));
    expect((await h.call(`/leave/requests/${req2.id}/reject`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(req2.version) }, body: {},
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

  it('excludes public holidays from a request working-day count', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    const type = await json<LeaveType>(await h.call('/leave/types', {
      tok: owner, org: ACME, method: 'POST', body: { code: 'sick', name: 'Sick leave', annualQuotaDays: 10 },
    }));

    // leave:approve gates holiday management — a Worker cannot add one.
    expect((await h.call('/leave/holidays', {
      tok: worker, org: ACME, method: 'POST', body: { date: '2026-09-16', name: 'X' },
    })).status).toBe(403);

    // The Owner adds a holiday on Wed 2026-09-16 (inside the Mon–Fri window below).
    const holiday = await json<Holiday>(await h.call('/leave/holidays', {
      tok: owner, org: ACME, method: 'POST', body: { date: '2026-09-16', name: 'Founders Day' },
    }));
    expect(holiday.holiday_date).toBe('2026-09-16');

    // A duplicate date is refused.
    expect((await h.call('/leave/holidays', {
      tok: owner, org: ACME, method: 'POST', body: { date: '2026-09-16', name: 'Dup' },
    })).status).toBe(409);

    // The Worker can see it.
    const list = await json<Holiday[]>(await h.call('/leave/holidays?year=2026', { tok: worker, org: ACME }));
    expect(list.some((x) => x.id === holiday.id)).toBe(true);

    // Mon 2026-09-14 → Fri 2026-09-18 is 5 weekdays; the holiday drops it to 4.
    const req = await json<Request>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-09-14', endDate: '2026-09-18' },
    }));
    expect(Number(req.working_days)).toBe(4);

    // Remove the holiday; a fresh (non-overlapping) request over a holiday-free
    // week now counts the full 5 weekdays.
    expect((await h.call(`/leave/holidays/${holiday.id}`, { tok: owner, org: ACME, method: 'DELETE' })).status).toBe(200);
    const req2 = await json<Request>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-09-21', endDate: '2026-09-25' },
    }));
    expect(Number(req2.working_days)).toBe(5);
  });

  it('charges a half day as 0.5 and rejects a multi-day half-day request', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    const type = await json<LeaveType>(await h.call('/leave/types', {
      tok: owner, org: ACME, method: 'POST', body: { code: 'half', name: 'Half-day leave', annualQuotaDays: 10 },
    }));

    // A half day on Mon 2026-11-16 (a working day, clear of the worker's other
    // requests) counts 0.5 and is flagged.
    const req = await json<Request>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-11-16', endDate: '2026-11-16', halfDay: true },
    }));
    expect(Number(req.working_days)).toBe(0.5);
    expect(req.half_day).toBe(true);

    // A half day spanning more than one date is refused (the DB check also guards it).
    expect((await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-11-23', endDate: '2026-11-24', halfDay: true },
    })).status).toBe(400);
  });
});
