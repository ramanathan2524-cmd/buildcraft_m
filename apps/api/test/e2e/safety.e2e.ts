/**
 * HTTP e2e for safety: §15.8 (every site worker/contractor can report, even with
 * minimal permissions), incident lifecycle with corrective-action gating, manage
 * permission, always-available emergency contacts, and cross-tenant isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Incident {
  id: string;
  status: string;
  type: string;
  version: number;
  closed_by: string | null;
}

d('HTTP e2e — safety', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function report(tok: string, body: object) {
    return h.call('/safety/incidents', { tok, org: ACME, method: 'POST', body });
  }
  async function patch(tok: string, id: string, body: object, version: number) {
    return h.call(`/safety/incidents/${id}`, {
      tok, org: ACME, method: 'PATCH', body, headers: { 'if-match': String(version) },
    });
  }

  it('§15.8: a worker (minimal perms) CAN report a safety incident and read it', async () => {
    const tok = await h.token(WORKER);
    const res = await report(tok, { projectId: PROJECT, title: 'Exposed rebar near walkway', severity: 'high' });
    expect([200, 201]).toContain(res.status);
    expect(((await res.json()) as { data: Incident }).data.status).toBe('reported');

    const list = await h.call(`/safety/incidents?projectId=${PROJECT}`, { tok, org: ACME });
    expect(list.status).toBe(200);
    expect(((await list.json()) as { data: Incident[] }).data.length).toBeGreaterThan(0);
  });

  it('a worker cannot manage/close incidents (no safety:manage) → 403', async () => {
    const tok = await h.token(WORKER);
    const inc = ((await (await report(tok, { projectId: PROJECT, title: 'Worker report 2' })).json()) as { data: Incident }).data;
    const res = await patch(tok, inc.id, { status: 'investigating' }, inc.version);
    expect(res.status).toBe(403);
  });

  it('near-miss reporting works', async () => {
    const res = await report(await h.token(WORKER), { projectId: PROJECT, type: 'near_miss', title: 'Nearly dropped a tool' });
    expect([200, 201]).toContain(res.status);
    expect(((await res.json()) as { data: Incident }).data.type).toBe('near_miss');
  });

  it('a non-member cannot report (403)', async () => {
    // Owner has safety:create but is not a project member of this project.
    const res = await report(await h.token(OWNER), { projectId: PROJECT, title: 'Owner not member' });
    expect(res.status).toBe(403);
  });

  it('emergency contacts are readable by any active member (worker and client)', async () => {
    const w = await h.call(`/safety/emergency-contacts?projectId=${PROJECT}`, { tok: await h.token(WORKER), org: ACME });
    expect(w.status).toBe(200);
    expect(((await w.json()) as { data: unknown[] }).data.length).toBeGreaterThan(0);

    // Client has no safety:* permissions but must still reach emergency contacts.
    const c = await h.call(`/safety/emergency-contacts?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(c.status).toBe(200);
  });

  it('owner manages the lifecycle; closing requires a corrective action; bad transition → 400', async () => {
    const owner = await h.token(OWNER);
    let inc = ((await (await report(await h.token(WORKER), { projectId: PROJECT, title: 'Lifecycle incident' })).json()) as { data: Incident }).data;

    // reported -> actioned is invalid
    const bad = await patch(owner, inc.id, { status: 'actioned' }, inc.version);
    expect(bad.status).toBe(400);

    // reported -> investigating -> actioned
    inc = ((await (await patch(owner, inc.id, { status: 'investigating' }, inc.version)).json()) as { data: Incident }).data;
    inc = ((await (await patch(owner, inc.id, { status: 'actioned' }, inc.version)).json()) as { data: Incident }).data;

    // actioned -> closed without corrective action is rejected
    const noCorrective = await patch(owner, inc.id, { status: 'closed' }, inc.version);
    expect(noCorrective.status).toBe(400);

    // with corrective action
    const closed = await patch(owner, inc.id, { status: 'closed', correctiveAction: 'Barricaded and capped rebar' }, inc.version);
    expect(closed.status).toBe(200);
    const closedInc = (await closed.json()) as { data: Incident };
    expect(closedInc.data.status).toBe('closed');
    expect(closedInc.data.closed_by).toBe(OWNER);
  });

  it('a worker cannot add emergency contacts (needs safety:manage) → 403; owner can', async () => {
    const worker = await h.call('/safety/emergency-contacts', {
      tok: await h.token(WORKER), org: ACME, method: 'POST', body: { name: 'X', phone: '123' },
    });
    expect(worker.status).toBe(403);

    const owner = await h.call('/safety/emergency-contacts', {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { projectId: PROJECT, name: 'Ambulance', role: 'Medical', phone: '108' },
    });
    expect([200, 201]).toContain(owner.status);
  });

  it('analytics reports the status/type/severity mix and the serious-open queue', async () => {
    const owner = await h.token(OWNER);
    // Seed a fresh high-severity report as the Worker (a project member with
    // safety:create — the Owner is deliberately not a member of this project),
    // then look at the project rollup as the Owner.
    await report(await h.token(WORKER), { projectId: PROJECT, type: 'incident', title: 'Scaffold collapse risk', severity: 'critical' });

    interface Analytics {
      total: number; open: number; closed: number; openSerious: number;
      byType: { incident: number; near_miss: number; hazard: number };
      bySeverity: { low: number; medium: number; high: number; critical: number };
      byStatus: { reported: number; investigating: number; actioned: number; closed: number };
      closureRate: number | null; nearMissRatio: number | null;
    }
    const res = await h.call(`/safety/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.total).toBeGreaterThanOrEqual(1);
    expect(a.byType.incident).toBeGreaterThanOrEqual(1);
    expect(a.bySeverity.critical).toBeGreaterThanOrEqual(1);
    expect(a.openSerious).toBeGreaterThanOrEqual(1);
    expect(a.closureRate === null || (a.closureRate >= 0 && a.closureRate <= 100)).toBe(true);

    // safety:read gates it — a client with no project access is refused.
    expect((await h.call(`/safety/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s safety incidents [§15.17]', async () => {
    const res = await h.call(`/safety/incidents?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Incident[] }).data).toHaveLength(0);
  });
});
