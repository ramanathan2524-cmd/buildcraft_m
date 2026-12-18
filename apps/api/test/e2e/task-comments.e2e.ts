/**
 * HTTP e2e for task collaboration comments.
 *
 * Comments are gated on `task:read` (not `task:update`), so a field worker —
 * who holds task:read but NOT task:update — can still discuss a task they can
 * see. Editing is author-only. Everything is tenant-isolated by RLS.
 *
 * Seed: Acme has one project (Acme Tower A) with the engineer, client and worker
 * as members; the owner holds every permission (incl. task:assign) so can create
 * a task on the project without being a member.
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
const ACME_TOWER = 'aaaa0003-0000-0000-0000-000000000001';

interface Task { id: string }
interface Comment { id: string; body: string; created_by: string | null; edited_at: string | null }

d('HTTP e2e — task comments', () => {
  let h: E2EHarness;
  let taskId: string;

  beforeAll(async () => {
    h = await createHarness();
    const owner = await h.token(OWNER);
    const r = await h.call('/tasks', {
      tok: owner,
      org: ACME,
      method: 'POST',
      body: { projectId: ACME_TOWER, title: 'Pour foundation — grid A' },
    });
    taskId = ((await r.json()) as { data: Task }).data.id;
  });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);

  it('lets a worker (task:read, no task:update) post and read a comment', async () => {
    const worker = await h.token(WORKER);
    const posted = await h.call(`/tasks/${taskId}/comments`, {
      tok: worker, org: ACME, method: 'POST', body: { body: 'Rebar inspection cleared at 9am.' },
    });
    expect(posted.status).toBe(201);
    const comment = ((await posted.json()) as { data: Comment }).data;
    expect(comment.body).toBe('Rebar inspection cleared at 9am.');
    expect(comment.created_by).toBe(WORKER);

    const list = await json<Comment[]>(await h.call(`/tasks/${taskId}/comments`, { tok: worker, org: ACME }));
    expect(list.map((c) => c.id)).toContain(comment.id);
  });

  it('includes comments in the task detail payload', async () => {
    const worker = await h.token(WORKER);
    const detail = await json<{ comments: Comment[] }>(await h.call(`/tasks/${taskId}`, { tok: worker, org: ACME }));
    expect(detail.comments.length).toBeGreaterThanOrEqual(1);
  });

  it('lets the author edit their own comment and stamps edited_at', async () => {
    const worker = await h.token(WORKER);
    const c = await json<Comment>(
      await h.call(`/tasks/${taskId}/comments`, { tok: worker, org: ACME, method: 'POST', body: { body: 'Typo here' } }),
    );
    expect(c.edited_at).toBeNull();
    const edited = await json<Comment>(
      await h.call(`/tasks/${taskId}/comments/${c.id}`, { tok: worker, org: ACME, method: 'PATCH', body: { body: 'Fixed wording' } }),
    );
    expect(edited.body).toBe('Fixed wording');
    expect(edited.edited_at).not.toBeNull();
  });

  it('forbids editing another user’s comment (author-only)', async () => {
    const worker = await h.token(WORKER);
    const engineer = await h.token(ENGINEER); // project member, has task:read
    const c = await json<Comment>(
      await h.call(`/tasks/${taskId}/comments`, { tok: worker, org: ACME, method: 'POST', body: { body: 'Worker note' } }),
    );
    const r = await h.call(`/tasks/${taskId}/comments/${c.id}`, {
      tok: engineer, org: ACME, method: 'PATCH', body: { body: 'tampering' },
    });
    expect(r.status).toBe(403);
  });

  it('rejects an empty comment body', async () => {
    const worker = await h.token(WORKER);
    const r = await h.call(`/tasks/${taskId}/comments`, { tok: worker, org: ACME, method: 'POST', body: { body: '' } });
    expect(r.status).toBe(400);
  });

  it('is tenant-isolated — another org cannot see or comment on the task', async () => {
    const g = await h.token(GLOBEX_OWNER);
    expect((await h.call(`/tasks/${taskId}/comments`, { tok: g, org: GLOBEX })).status).toBe(404);
    const r = await h.call(`/tasks/${taskId}/comments`, { tok: g, org: GLOBEX, method: 'POST', body: { body: 'x' } });
    expect(r.status).toBe(404);
  });
});
