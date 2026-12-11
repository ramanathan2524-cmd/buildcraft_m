/**
 * HTTP e2e for tasks: create (with offline idempotency), list/assigned, detail +
 * checklist, optimistic concurrency (If-Match), server-validated status
 * transitions, assignment permission, and cross-tenant isolation.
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

interface Task {
  id: string;
  status: string;
  version: number;
  assignee_id: string | null;
}

d('HTTP e2e — tasks', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createTask(tok: string, body: object, idem?: string) {
    return h.call('/tasks', {
      tok,
      org: ACME,
      method: 'POST',
      body,
      headers: idem ? { 'idempotency-key': idem } : undefined,
    });
  }

  it('owner creates a task assigned to an engineer (project member)', async () => {
    const res = await createTask(await h.token(OWNER), {
      projectId: PROJECT,
      title: 'Install formwork',
      assigneeId: ENGINEER,
      priority: 'high',
    });
    expect([200, 201]).toContain(res.status);
    const t = ((await res.json()) as { data: Task }).data;
    expect(t.status).toBe('open');
    expect(t.assignee_id).toBe(ENGINEER);
    expect(t.version).toBe(1);
  });

  it('rejects assigning to a non-project-member (400)', async () => {
    const res = await createTask(await h.token(OWNER), {
      projectId: PROJECT,
      title: 'Bad assignee',
      assigneeId: OWNER, // owner is not a project_member of this project
    });
    expect(res.status).toBe(400);
  });

  it('create is idempotent per Idempotency-Key (offline retry safety)', async () => {
    const key = randomUUID();
    const tok = await h.token(OWNER);
    const a = ((await (await createTask(tok, { projectId: PROJECT, title: 'Retryable' }, key)).json()) as { data: Task }).data;
    const b = ((await (await createTask(tok, { projectId: PROJECT, title: 'Retryable' }, key)).json()) as { data: Task }).data;
    expect(a.id).toBe(b.id); // same task returned, not a duplicate
  });

  it('engineer sees tasks assigned to them', async () => {
    const res = await h.call('/tasks/me', { tok: await h.token(ENGINEER), org: ACME });
    expect(res.status).toBe(200);
    const list = ((await res.json()) as { data: Task[] }).data;
    expect(list.length).toBeGreaterThan(0);
  });

  it('a client without task:read cannot list project tasks (403)', async () => {
    const res = await h.call(`/tasks?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(res.status).toBe(403);
  });

  it('optimistic concurrency: correct If-Match updates; stale If-Match → 409', async () => {
    const tok = await h.token(OWNER);
    const t = ((await (await createTask(tok, { projectId: PROJECT, title: 'Concurrency' })).json()) as { data: Task }).data;

    const ok = await h.call(`/tasks/${t.id}`, {
      tok,
      org: ACME,
      method: 'PATCH',
      body: { status: 'in_progress' },
      headers: { 'if-match': String(t.version) },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { data: Task }).data.version).toBe(t.version + 1);

    const stale = await h.call(`/tasks/${t.id}`, {
      tok,
      org: ACME,
      method: 'PATCH',
      body: { status: 'done' },
      headers: { 'if-match': String(t.version) }, // stale
    });
    expect(stale.status).toBe(409);
  });

  it('rejects an invalid status transition (open → verified) → 400', async () => {
    const tok = await h.token(OWNER);
    const t = ((await (await createTask(tok, { projectId: PROJECT, title: 'Transition' })).json()) as { data: Task }).data;
    const res = await h.call(`/tasks/${t.id}`, {
      tok,
      org: ACME,
      method: 'PATCH',
      body: { status: 'verified' },
      headers: { 'if-match': String(t.version) },
    });
    expect(res.status).toBe(400);
  });

  it('engineer can update status but not reassign (needs task:assign) → 403', async () => {
    const owner = await h.token(OWNER);
    const t = ((await (await createTask(owner, { projectId: PROJECT, title: 'Reassign', assigneeId: ENGINEER })).json()) as { data: Task }).data;

    const eng = await h.token(ENGINEER);
    const statusOk = await h.call(`/tasks/${t.id}`, {
      tok: eng,
      org: ACME,
      method: 'PATCH',
      body: { status: 'in_progress' },
      headers: { 'if-match': String(t.version) },
    });
    expect(statusOk.status).toBe(200);

    const v = ((await statusOk.json()) as { data: Task }).data.version;
    const reassign = await h.call(`/tasks/${t.id}`, {
      tok: eng,
      org: ACME,
      method: 'PATCH',
      body: { assigneeId: OWNER },
      headers: { 'if-match': String(v) },
    });
    expect(reassign.status).toBe(403);
  });

  it('checklist: add item and toggle done; visible in task detail', async () => {
    const tok = await h.token(OWNER);
    const t = ((await (await createTask(tok, { projectId: PROJECT, title: 'With checklist' })).json()) as { data: Task }).data;

    const add = await h.call(`/tasks/${t.id}/checklist`, {
      tok,
      org: ACME,
      method: 'POST',
      body: { text: 'Check rebar spacing' },
    });
    expect([200, 201]).toContain(add.status);
    const itemId = ((await add.json()) as { data: { id: string } }).data.id;

    const toggle = await h.call(`/tasks/${t.id}/checklist/${itemId}`, {
      tok,
      org: ACME,
      method: 'PATCH',
      body: { done: true },
    });
    expect(toggle.status).toBe(200);

    const detail = await h.call(`/tasks/${t.id}`, { tok, org: ACME });
    const body = (await detail.json()) as { data: { checklist: { id: string; done: boolean }[] } };
    expect(body.data.checklist.find((i) => i.id === itemId)?.done).toBe(true);
  });

  it('analytics reports the status/priority mix, completion and active pressure', async () => {
    const owner = await h.token(OWNER);
    // Seed a high-priority task so the active/high-priority pressure is non-zero.
    await createTask(owner, { projectId: PROJECT, title: 'Pour slab', priority: 'urgent' });

    interface Analytics {
      total: number; active: number; completed: number; blocked: number;
      overdue: number; dueSoon: number; highPriorityActive: number;
      byStatus: { open: number; in_progress: number; blocked: number; done: number; verified: number; cancelled: number };
      byPriority: { low: number; medium: number; high: number; urgent: number };
      completionRate: number | null;
    }
    const res = await h.call(`/tasks/analytics?projectId=${PROJECT}`, { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.total).toBeGreaterThanOrEqual(1);
    expect(a.active).toBeGreaterThanOrEqual(1);
    expect(a.highPriorityActive).toBeGreaterThanOrEqual(1);
    expect(a.completionRate === null || (a.completionRate >= 0 && a.completionRate <= 100)).toBe(true);

    // task:read gates it — a client (no task:read) is refused.
    expect((await h.call(`/tasks/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s tasks [§15.17]', async () => {
    const res = await h.call(`/tasks?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Task[] }).data).toHaveLength(0);
  });
});
