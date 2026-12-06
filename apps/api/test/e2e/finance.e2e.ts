/**
 * HTTP e2e for finance (phase 5, slice 1): cost codes, project budget lines,
 * expenses with a maker-checker approval lifecycle, immutability of approved
 * records (corrections via reversal), budget-vs-actual, optimistic concurrency,
 * permission scoping, and cross-tenant isolation.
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

interface CostCode { id: string; code: string; name: string }
interface Expense {
  id: string; number: string; description: string; amount: string; status: string;
  cost_code_id: string | null; reverses_id: string | null; created_by: string | null;
  approved_by: string | null; version: number;
}
interface Bva { cost_code_id: string; code: string; budget: string; actual: string }

d('HTTP e2e — finance (cost codes, budgets, expenses)', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createCostCode(tok: string, code: string, name = code) {
    return h.call('/finance/cost-codes', { tok, org: ACME, method: 'POST', body: { code, name } });
  }
  async function newCostCode(code: string): Promise<CostCode> {
    const res = await createCostCode(await h.token(OWNER), code);
    return ((await res.json()) as { data: CostCode }).data;
  }
  async function createExpense(tok: string, costCodeId: string, amount = 1000, description = 'Concrete pour') {
    return h.call('/finance/expenses', {
      tok, org: ACME, method: 'POST', body: { projectId: PROJECT, costCodeId, description, amount },
    });
  }
  async function expAction(tok: string, id: string, action: string, version: number, body?: object) {
    return h.call(`/finance/expenses/${id}/${action}`, {
      tok, org: ACME, method: 'POST', body: body ?? {}, headers: { 'if-match': String(version) },
    });
  }
  async function bvaFor(tok: string, costCodeId: string): Promise<Bva | undefined> {
    const res = await h.call(`/finance/budget-vs-actual?projectId=${PROJECT}`, { tok, org: ACME });
    const rows = ((await res.json()) as { data: Bva[] }).data;
    return rows.find((r) => r.cost_code_id === costCodeId);
  }

  it('only finance:manage can create cost codes; duplicate 409; finance:read can list', async () => {
    const owner = await h.token(OWNER);
    const r1 = await createCostCode(owner, 'CC-100', 'Concrete works');
    expect([200, 201]).toContain(r1.status);
    const dup = await createCostCode(owner, 'CC-100', 'dup');
    expect(dup.status).toBe(409);

    const eng = await h.token(ENGINEER);
    expect((await createCostCode(eng, 'CC-101')).status).toBe(403); // finance:read only

    const list = await h.call('/finance/cost-codes', { tok: eng, org: ACME });
    expect(list.status).toBe(200);
    expect(((await list.json()) as { data: CostCode[] }).data.some((c) => c.code === 'CC-100')).toBe(true);
  });

  it('finance:manage sets a budget line; it surfaces in budget-vs-actual', async () => {
    const cc = await newCostCode('CC-BUD');
    const put = await h.call('/finance/budget', {
      tok: await h.token(OWNER), org: ACME, method: 'PUT',
      body: { projectId: PROJECT, costCodeId: cc.id, amount: 50000 },
    });
    expect(put.status).toBe(200);

    const row = await bvaFor(await h.token(ENGINEER), cc.id);
    expect(row).toBeDefined();
    expect(Number(row!.budget)).toBe(50000);
    expect(Number(row!.actual)).toBe(0);

    // engineer (finance:read) cannot set a budget
    const forbidden = await h.call('/finance/budget', {
      tok: await h.token(ENGINEER), org: ACME, method: 'PUT',
      body: { projectId: PROJECT, costCodeId: cc.id, amount: 1 },
    });
    expect(forbidden.status).toBe(403);
  });

  it('project member with expense:create raises an expense; client without expense:read is blocked', async () => {
    const cc = await newCostCode('CC-EXP');
    const res = await createExpense(await h.token(ENGINEER), cc.id, 1500);
    expect([200, 201]).toContain(res.status);
    const exp = ((await res.json()) as { data: Expense }).data;
    expect(exp.status).toBe('draft');
    expect(exp.number).toMatch(/^EXP-\d{4}$/);
    expect(Number(exp.amount)).toBe(1500);

    const client = await h.call(`/finance/expenses?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('unknown cost code is rejected at create time', async () => {
    const res = await createExpense(await h.token(ENGINEER), '00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(400);
  });

  it('lifecycle: engineer submits → owner approves; engineer cannot approve; cannot approve a draft', async () => {
    const cc = await newCostCode('CC-LIFE');
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let exp = ((await (await createExpense(eng, cc.id, 2000)).json()) as { data: Expense }).data;

    // cannot approve a draft
    expect((await expAction(owner, exp.id, 'approve', exp.version)).status).toBe(400);

    // engineer submits
    const sub = await expAction(eng, exp.id, 'submit', exp.version);
    expect(sub.status).toBe(201);
    exp = ((await sub.json()) as { data: Expense }).data;
    expect(exp.status).toBe('submitted');

    // engineer lacks expense:approve
    expect((await expAction(eng, exp.id, 'approve', exp.version)).status).toBe(403);

    // owner (≠ creator) approves
    const appr = await expAction(owner, exp.id, 'approve', exp.version);
    expect(appr.status).toBe(201);
    const approved = ((await appr.json()) as { data: Expense }).data;
    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(OWNER);
  });

  it('approved expenses are immutable; actual reflects them; reversal nets them back out', async () => {
    const cc = await newCostCode('CC-REV');
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let exp = ((await (await createExpense(eng, cc.id, 4000)).json()) as { data: Expense }).data;
    exp = ((await (await expAction(eng, exp.id, 'submit', exp.version)).json()) as { data: Expense }).data;
    exp = ((await (await expAction(owner, exp.id, 'approve', exp.version)).json()) as { data: Expense }).data;
    expect(exp.status).toBe('approved');

    // actual now reflects the approved amount
    expect(Number((await bvaFor(eng, cc.id))!.actual)).toBe(4000);

    // approved record cannot be edited
    const edit = await h.call(`/finance/expenses/${exp.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { amount: 1 }, headers: { 'if-match': String(exp.version) },
    });
    expect(edit.status).toBe(409);

    // reverse (finance:manage) creates a linked negative, approved entry
    const rev = await h.call(`/finance/expenses/${exp.id}/reverse`, { tok: owner, org: ACME, method: 'POST' });
    expect(rev.status).toBe(201);
    const reversal = ((await rev.json()) as { data: Expense }).data;
    expect(reversal.reverses_id).toBe(exp.id);
    expect(Number(reversal.amount)).toBe(-4000);
    expect(reversal.status).toBe('approved');

    // actual nets back to zero
    expect(Number((await bvaFor(eng, cc.id))!.actual)).toBe(0);

    // cannot reverse twice, nor reverse a reversal
    expect((await h.call(`/finance/expenses/${exp.id}/reverse`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(409);
    expect((await h.call(`/finance/expenses/${reversal.id}/reverse`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);
  });

  it('reject path records a reason', async () => {
    const cc = await newCostCode('CC-REJ');
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let exp = ((await (await createExpense(eng, cc.id, 300)).json()) as { data: Expense }).data;
    exp = ((await (await expAction(eng, exp.id, 'submit', exp.version)).json()) as { data: Expense }).data;
    const rej = await expAction(owner, exp.id, 'reject', exp.version, { rejectReason: 'Missing receipt' });
    expect(rej.status).toBe(201);
    expect(((await rej.json()) as { data: Expense }).data.status).toBe('rejected');
  });

  it('optimistic concurrency: stale If-Match on submit → 409', async () => {
    const cc = await newCostCode('CC-CONC');
    const eng = await h.token(ENGINEER);
    const exp = ((await (await createExpense(eng, cc.id, 10)).json()) as { data: Expense }).data;
    expect((await expAction(eng, exp.id, 'submit', exp.version)).status).toBe(201);
    expect((await expAction(eng, exp.id, 'submit', exp.version)).status).toBe(409); // stale
  });

  it('budget-health reports utilisation and under/near/over status, tunable threshold', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);

    // A cost code budgeted 1000 with 950 approved → 95% consumed → near (default 90%).
    const near = await newCostCode('CC-HEALTH-N');
    await h.call('/finance/budget', { tok: owner, org: ACME, method: 'PUT', body: { projectId: PROJECT, costCodeId: near.id, amount: 1000 } });
    let e = ((await (await createExpense(eng, near.id, 950)).json()) as { data: Expense }).data;
    e = ((await (await expAction(eng, e.id, 'submit', e.version)).json()) as { data: Expense }).data;
    await expAction(owner, e.id, 'approve', e.version);

    // A cost code budgeted 100 with 150 approved → over.
    const over = await newCostCode('CC-HEALTH-O');
    await h.call('/finance/budget', { tok: owner, org: ACME, method: 'PUT', body: { projectId: PROJECT, costCodeId: over.id, amount: 100 } });
    let eo = ((await (await createExpense(eng, over.id, 150)).json()) as { data: Expense }).data;
    eo = ((await (await expAction(eng, eo.id, 'submit', eo.version)).json()) as { data: Expense }).data;
    await expAction(owner, eo.id, 'approve', eo.version);

    interface Health { nearThresholdPct: number; lines: { costCodeId: string; utilizationPct: number | null; status: string; remaining: number }[]; summary: { overCount: number; status: string } }
    const fetchHealth = async (q = ''): Promise<Health> =>
      ((await (await h.call(`/finance/budget-health?projectId=${PROJECT}${q}`, { tok: eng, org: ACME })).json()) as { data: Health }).data;

    const health = await fetchHealth();
    expect(health.nearThresholdPct).toBe(90);
    const nearLine = health.lines.find((l) => l.costCodeId === near.id)!;
    expect(nearLine.utilizationPct).toBe(95);
    expect(nearLine.status).toBe('near');
    const overLine = health.lines.find((l) => l.costCodeId === over.id)!;
    expect(overLine.status).toBe('over');
    expect(overLine.remaining).toBe(-50);
    expect(health.summary.overCount).toBeGreaterThanOrEqual(1);

    // Raising the near threshold to 99% drops the 95% line back to under.
    const relaxed = await fetchHealth('&near=99');
    expect(relaxed.nearThresholdPct).toBe(99);
    expect(relaxed.lines.find((l) => l.costCodeId === near.id)!.status).toBe('under');

    // finance:read gates it — a client without it is refused.
    expect((await h.call(`/finance/budget-health?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s cost codes or expenses [§15.17]', async () => {
    const g = await h.token(GLOBEX_OWNER);
    const codes = await h.call('/finance/cost-codes', { tok: g, org: GLOBEX });
    expect(((await codes.json()) as { data: CostCode[] }).data.some((c) => c.code.startsWith('CC-'))).toBe(false);

    const exps = await h.call(`/finance/expenses?projectId=${PROJECT}`, { tok: g, org: GLOBEX });
    expect(exps.status).toBe(200);
    expect(((await exps.json()) as { data: Expense[] }).data).toHaveLength(0);
  });
});
