/**
 * HTTP e2e for RFIs: raise, answer (permission-gated), close/reopen lifecycle,
 * optimistic concurrency, permission scoping, cross-tenant isolation.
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
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface RfiResponse { state: string; dueDate: string | null; daysRemaining: number | null; overdue: boolean; answeredLate: boolean | null }
interface Rfi { id: string; number: string; status: string; version: number; answered_by: string | null; closed_by: string | null; response?: RfiResponse }
interface WorklistItem { id: string; number: string; state: string; daysRemaining: number }

const dateOffset = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

d('HTTP e2e — RFIs', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function raise(tok: string, body: object) {
    return h.call('/rfis', { tok, org: ACME, method: 'POST', body });
  }

  it('engineer raises an RFI (auto-numbered); enrolled client reads it (scoped rfi:read)', async () => {
    const res = await raise(await h.token(ENGINEER), { projectId: PROJECT, subject: 'Beam size?', question: 'Confirm beam B1 size' });
    expect([200, 201]).toContain(res.status);
    const rfi = ((await res.json()) as { data: Rfi }).data;
    expect(rfi.status).toBe('open');
    expect(rfi.number).toMatch(/^RFI-\d{3}$/);

    // Since 0041 the Client holds project-scoped rfi:read and is enrolled on the
    // seeded project, so this is 200 (RLS confines the rows to their projects —
    // cross-project confinement is covered in client-scope-field.e2e.ts).
    const client = await h.call(`/rfis?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(200);
  });

  it('rejects a bogus drawingId (400)', async () => {
    const res = await raise(await h.token(ENGINEER), { projectId: PROJECT, subject: 'x', question: 'y', drawingId: randomUUID() });
    expect(res.status).toBe(400);
  });

  it('answer is permission-gated; lifecycle open→answered→closed→open with If-Match', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let rfi = ((await (await raise(eng, { projectId: PROJECT, subject: 'Spec?', question: 'Which grade of concrete?' })).json()) as { data: Rfi }).data;

    // engineer lacks rfi:answer
    const engAns = await h.call(`/rfis/${rfi.id}/answer`, {
      tok: eng, org: ACME, method: 'POST', body: { answer: 'M30' }, headers: { 'if-match': String(rfi.version) },
    });
    expect(engAns.status).toBe(403);

    // owner answers
    const ans = await h.call(`/rfis/${rfi.id}/answer`, {
      tok: owner, org: ACME, method: 'POST', body: { answer: 'Use M30' }, headers: { 'if-match': String(rfi.version) },
    });
    expect(ans.status).toBe(201);
    rfi = ((await ans.json()) as { data: Rfi }).data;
    expect(rfi.status).toBe('answered');
    expect(rfi.answered_by).toBe(OWNER);

    // answering again (not open) fails
    const again = await h.call(`/rfis/${rfi.id}/answer`, {
      tok: owner, org: ACME, method: 'POST', body: { answer: 'again' }, headers: { 'if-match': String(rfi.version) },
    });
    expect(again.status).toBe(400);

    // engineer closes (rfi:update)
    const close = await h.call(`/rfis/${rfi.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { status: 'closed' }, headers: { 'if-match': String(rfi.version) },
    });
    expect(close.status).toBe(200);
    rfi = ((await close.json()) as { data: Rfi }).data;
    expect(rfi.status).toBe('closed');
    expect(rfi.closed_by).toBe(ENGINEER);

    // reopen
    const reopen = await h.call(`/rfis/${rfi.id}`, {
      tok: eng, org: ACME, method: 'PATCH', body: { status: 'open' }, headers: { 'if-match': String(rfi.version) },
    });
    expect(reopen.status).toBe(200);
    expect(((await reopen.json()) as { data: Rfi }).data.status).toBe('open');
  });

  it('optimistic concurrency: stale If-Match → 409', async () => {
    const eng = await h.token(ENGINEER);
    const rfi = ((await (await raise(eng, { projectId: PROJECT, subject: 'Concurrency', question: 'concurrent?' })).json()) as { data: Rfi }).data;
    const ok = await h.call(`/rfis/${rfi.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { priority: 'high' }, headers: { 'if-match': String(rfi.version) } });
    expect(ok.status).toBe(200);
    const stale = await h.call(`/rfis/${rfi.id}`, { tok: eng, org: ACME, method: 'PATCH', body: { status: 'closed' }, headers: { 'if-match': String(rfi.version) } });
    expect(stale.status).toBe(409);
  });

  it('computes response state and lists an overdue RFI on the worklist', async () => {
    const eng = await h.token(ENGINEER);

    // An RFI whose response was due two days ago → overdue.
    const overdue = ((await (await raise(eng, {
      projectId: PROJECT, subject: 'Overdue clash', question: 'Resolve clash at grid C3', dueDate: dateOffset(-2),
    })).json()) as { data: Rfi }).data;
    expect(overdue.response?.state).toBe('overdue');
    expect(overdue.response?.overdue).toBe(true);
    expect(overdue.response?.daysRemaining).toBe(-2);

    // An RFI due well in the future → on_track, not on the worklist.
    const future = ((await (await raise(eng, {
      projectId: PROJECT, subject: 'Future query', question: 'Later', dueDate: dateOffset(30),
    })).json()) as { data: Rfi }).data;
    expect(future.response?.state).toBe('on_track');

    // The worklist carries the overdue one (most-overdue first) but not the future one.
    const wl = ((await (await h.call(`/rfis/response-due?projectId=${PROJECT}`, { tok: eng, org: ACME })).json()) as { data: WorklistItem[] }).data;
    const mine = wl.find((i) => i.id === overdue.id);
    expect(mine?.state).toBe('overdue');
    expect(wl.some((i) => i.id === future.id)).toBe(false);

    // The enrolled client holds scoped rfi:read (0041) → reaches the worklist
    // (200); RLS confines it to their own projects.
    expect((await h.call(`/rfis/response-due?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(200);
  });

  it('another tenant cannot see this org’s RFIs [§15.17]', async () => {
    const res = await h.call(`/rfis?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Rfi[] }).data).toHaveLength(0);
  });
});
