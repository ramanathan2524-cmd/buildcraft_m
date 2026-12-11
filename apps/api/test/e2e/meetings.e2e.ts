/**
 * HTTP e2e for meeting minutes & action items (phase 7). Against a real database
 * through the restricted runtime role:
 *   • meeting:manage gates authoring; a client (no meeting perms) is refused;
 *   • minutes are drafted with action items, then ISSUED (frozen) — once issued
 *     the minute text and the action-item set can no longer be edited;
 *   • an action item's STATUS still moves after issue (post-meeting tracking),
 *     and a terminal status stamps closed_at;
 *   • issued minutes can be reopened to draft, edited and re-issued;
 *   • cross-tenant isolation — another org never sees this org's minutes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Meeting { id: string; code: string; status: string; version: number }
interface Action { id: string; seq: number; status: string; closed_at: string | null }

d('HTTP e2e — meeting minutes', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const create = (tok: string, title = 'Weekly coordination', org = ACME) =>
    h.call('/meetings', { tok, org, method: 'POST', body: { projectId: PROJECT, title, meetingDate: '2026-01-15' } });
  const getMtg = async (tok: string, id: string) =>
    (await (await h.call(`/meetings/${id}`, { tok, org: ACME })).json()) as { data: { meeting: Meeting; actionItems: Action[] } };
  const addAction = (tok: string, id: string, body: object) =>
    h.call(`/meetings/${id}/actions`, { tok, org: ACME, method: 'POST', body });
  const issue = (tok: string, m: Meeting) =>
    h.call(`/meetings/${m.id}/issue`, { tok, org: ACME, method: 'POST', headers: { 'if-match': String(m.version) } });

  it('meeting:manage gates creation (client refused)', async () => {
    expect((await create(await h.token(CLIENT))).status).toBe(403);
    const ok = await create(await h.token(OWNER));
    expect([200, 201]).toContain(ok.status);
    expect(((await ok.json()) as { data: Meeting }).data.code).toMatch(/^MOM-\d{3}$/);
  });

  it('action items are frozen on issue, but their status still moves afterwards', async () => {
    const owner = await h.token(OWNER);
    let m = ((await create(owner).then((r) => r.json())) as { data: Meeting }).data;

    // Add two action items in draft; they number 1,2.
    expect([200, 201]).toContain((await addAction(owner, m.id, { description: 'Order rebar', assignee: 'Ravi', dueDate: '2026-01-22' })).status);
    const a2 = ((await addAction(owner, m.id, { description: 'Confirm crane slot' }).then((r) => r.json())) as { data: Action }).data;
    expect(a2.seq).toBe(2);

    // Issue → minutes frozen: adding another action item is refused.
    m = (await getMtg(owner, m.id)).data.meeting;
    const issued = await issue(owner, m);
    expect(issued.status).toBe(201);
    expect(((await issued.json()) as { data: Meeting }).data.status).toBe('issued');
    expect((await addAction(owner, m.id, { description: 'too late' })).status).toBe(400);

    // …but an action item's status can still advance (post-meeting tracking).
    const done = await h.call(`/meetings/${m.id}/actions/${a2.id}/status`, { tok: owner, org: ACME, method: 'POST', body: { status: 'done' } });
    expect(done.status).toBe(201);
    const after = ((await done.json()) as { data: Action }).data;
    expect(after.status).toBe('done');
    expect(after.closed_at).not.toBeNull();
  });

  it('issued minutes can be reopened, edited and re-issued', async () => {
    const owner = await h.token(OWNER);
    let m = ((await create(owner).then((r) => r.json())) as { data: Meeting }).data;
    await addAction(owner, m.id, { description: 'Draft item' });
    m = (await getMtg(owner, m.id)).data.meeting;
    m = ((await issue(owner, m).then((r) => r.json())) as { data: Meeting }).data;

    // Reopen → draft, add an item, re-issue.
    const reopened = await h.call(`/meetings/${m.id}/reopen`, { tok: owner, org: ACME, method: 'POST', headers: { 'if-match': String(m.version) } });
    expect(reopened.status).toBe(201);
    m = ((await reopened.json()) as { data: Meeting }).data;
    expect(m.status).toBe('draft');
    expect([200, 201]).toContain((await addAction(owner, m.id, { description: 'Added after reopen' })).status);
    m = (await getMtg(owner, m.id)).data.meeting;
    expect((await issue(owner, m)).status).toBe(201);
  });

  it('action-item analytics tracks open items and overdue across meetings', async () => {
    const owner = await h.token(OWNER);
    const m = ((await (await create(owner, 'Action tracking meeting')).json()) as { data: Meeting }).data;
    // An overdue open item and a future one, both while the minutes are a draft.
    await addAction(owner, m.id, { description: 'Overdue item', assignee: 'Asha', dueDate: '2020-01-01' });
    await addAction(owner, m.id, { description: 'Future item', assignee: 'Asha', dueDate: '2099-01-01' });

    interface AssigneeLoad { assignee: string; open: number; overdue: number }
    interface Analytics {
      total: number; open: number; done: number; cancelled: number;
      overdue: number; dueSoon: number; completionRate: number | null; byAssignee: AssigneeLoad[];
    }
    const res = await h.call(`/meetings/action-items/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.open).toBeGreaterThanOrEqual(2);
    expect(a.overdue).toBeGreaterThanOrEqual(1);
    const asha = a.byAssignee.find((x) => x.assignee === 'Asha');
    expect(asha?.open).toBeGreaterThanOrEqual(2);
    expect(asha?.overdue).toBeGreaterThanOrEqual(1);

    // meeting:read gates it — a client (no meeting perms) is refused.
    expect((await h.call(`/meetings/action-items/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('isolates tenants — another org never sees this org’s minutes [§15.17]', async () => {
    await create(await h.token(OWNER), 'Confidential minutes');
    const other = await h.call('/meetings?projectId=' + PROJECT, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { data: Meeting[] }).data).toHaveLength(0);
  });
});
