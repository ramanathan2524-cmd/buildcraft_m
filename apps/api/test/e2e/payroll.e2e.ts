/**
 * HTTP e2e for HR / payroll (phase 7). Against a real database through the
 * restricted runtime role. Payroll is Owner-gated (confidential wage data):
 *   • payroll:read gates viewing — a SiteEngineer is refused;
 *   • an Owner sets a worker's wage rate (upsert) and it lists back;
 *   • generating a run over a period creates a draft run (+ lines from closed
 *     attendance in range — none in the harness window, so worker_count 0);
 *   • a draft can't be exported (400); approve (If-Match) freezes it; an
 *     approved run can't be re-approved and exports a CSV with a header row;
 *   • cross-tenant isolation (404).
 *
 * The hours→gross aggregation itself is covered exhaustively by the pure-util
 * unit tests (the API cannot backdate attendance to synthesise real spans).
 *
 * A second case covers the leave→payroll tie-in (0056): approved PAID leave
 * inside the run's period is paid at the flat daily rate and shows up on the
 * worker's line (leave_days / leave_pay) and in the run's gross — provable
 * without attendance, since leave days come from the leave module, not spans.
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

interface Run { id: string; code: string; status: string; version: number; worker_count: number; total_leave_days: string }
interface WageRate { user_id: string; hourly_rate: string }
interface Line { user_id: string; days_worked: number; leave_days: string; leave_pay: string; gross_pay: string }
interface LeaveType { id: string }
interface LeaveReq { id: string; version: number }

d('HTTP e2e — HR / payroll', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('sets a wage rate, generates, approves and exports a run', async () => {
    const owner = await h.token(OWNER);

    // payroll:read gates viewing — a SiteEngineer cannot.
    expect((await h.call('/payroll/wage-rates', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);

    // Owner sets the worker's wage rate (upsert).
    const rate = await json<WageRate>(await h.call(`/payroll/wage-rates/${WORKER}`, {
      tok: owner, org: ACME, method: 'PUT',
      body: { hourlyRate: 150, overtimeMultiplier: 2, standardDailyHours: 8 },
    }));
    expect(rate.user_id).toBe(WORKER);
    expect(Number(rate.hourly_rate)).toBe(150);

    const rates = await json<WageRate[]>(await h.call('/payroll/wage-rates', { tok: owner, org: ACME }));
    expect(rates.some((r) => r.user_id === WORKER)).toBe(true);

    // Generate a run over a past period.
    const { run } = await json<{ run: Run }>(await h.call('/payroll-runs', {
      tok: owner, org: ACME, method: 'POST',
      body: { periodStart: '2026-01-01', periodEnd: '2026-01-31' },
    }));
    expect(run.code).toMatch(/^PAY-/);
    expect(run.status).toBe('draft');

    // A draft run cannot be exported.
    expect((await h.call(`/payroll-runs/${run.id}/export`, { tok: owner, org: ACME })).status).toBe(400);

    // Approve (If-Match) freezes it.
    const approved = await json<Run>(await h.call(`/payroll-runs/${run.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(run.version) },
    }));
    expect(approved.status).toBe('approved');

    // Re-approving an approved run is refused.
    expect((await h.call(`/payroll-runs/${run.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(approved.version) },
    })).status).toBe(400);

    // The approved run exports a CSV with a header row.
    const exported = await json<{ filename: string; csv: string }>(await h.call(`/payroll-runs/${run.id}/export`, { tok: owner, org: ACME }));
    expect(exported.filename).toContain(run.code);
    expect(exported.csv.split('\r\n')[0]).toContain('gross_pay');

    // Cross-tenant: Globex's owner can't see Acme's run.
    expect((await h.call(`/payroll-runs/${run.id}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX })).status).toBe(404);
  });

  it('pays approved paid leave inside the run period', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);

    // A known flat rate: 1 leave day = 8h × 100 = 800.
    await h.call(`/payroll/wage-rates/${WORKER}`, {
      tok: owner, org: ACME, method: 'PUT', body: { hourlyRate: 100, overtimeMultiplier: 2, standardDailyHours: 8 },
    });

    // A PAID leave type (distinct code so it doesn't collide with leave.e2e).
    const type = await json<LeaveType>(await h.call('/leave/types', {
      tok: owner, org: ACME, method: 'POST', body: { code: 'paidvac', name: 'Paid vacation', paid: true, annualQuotaDays: 20 },
    }));

    // The Worker takes one weekday off (Tue 2026-10-06) and the Owner approves.
    const req = await json<LeaveReq>(await h.call('/leave/requests', {
      tok: worker, org: ACME, method: 'POST',
      body: { leaveTypeId: type.id, startDate: '2026-10-06', endDate: '2026-10-06' },
    }));
    const approved = await json<LeaveReq>(await h.call(`/leave/requests/${req.id}/approve`, {
      tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(req.version) },
    }));
    expect(approved).toBeTruthy();

    // A run over October picks that day up — no attendance needed.
    const { run, lines } = await json<{ run: Run; lines: Line[] }>(await h.call('/payroll-runs', {
      tok: owner, org: ACME, method: 'POST', body: { periodStart: '2026-10-01', periodEnd: '2026-10-31' },
    }));
    expect(Number(run.total_leave_days)).toBeGreaterThanOrEqual(1);

    const line = lines.find((l) => l.user_id === WORKER)!;
    expect(line).toBeTruthy();
    expect(line.days_worked).toBe(0);     // no attendance
    expect(Number(line.leave_days)).toBe(1);
    expect(Number(line.leave_pay)).toBe(800);
    expect(Number(line.gross_pay)).toBe(800);
  });
});
