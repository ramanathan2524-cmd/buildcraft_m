/**
 * HTTP e2e for chat: channel creation + membership-gated access (RLS), messages,
 * mentions → notifications, read receipts / unread counts, non-member denial, and
 * cross-tenant isolation. (Live fan-out is Supabase Realtime — hosted.)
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
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Channel { id: string; name: string | null; unread?: number }
interface Message { id: string; body: string; sender_id: string | null }

d('HTTP e2e — chat', () => {
  let h: E2EHarness;
  let channelId: string;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function channels(tok: string) {
    const res = await h.call('/chat/channels', { tok, org: ACME });
    return { status: res.status, data: ((await res.json()) as { data: Channel[] }).data };
  }

  it('engineer creates a project channel with a member; client without chat:read is blocked', async () => {
    const res = await h.call('/chat/channels', {
      tok: await h.token(ENGINEER), org: ACME, method: 'POST',
      body: { projectId: PROJECT, type: 'project', name: 'Site crew', memberIds: [WORKER] },
    });
    expect([200, 201]).toContain(res.status);
    channelId = ((await res.json()) as { data: Channel }).data.id;

    const client = await h.call('/chat/channels', { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('members see the channel; a non-member (owner) does not', async () => {
    expect((await channels(await h.token(ENGINEER))).data.some((c) => c.id === channelId)).toBe(true);
    expect((await channels(await h.token(WORKER))).data.some((c) => c.id === channelId)).toBe(true);
    expect((await channels(await h.token(OWNER))).data.some((c) => c.id === channelId)).toBe(false);
  });

  it('a non-member cannot read or post (RLS) → 403', async () => {
    const owner = await h.token(OWNER);
    const read = await h.call(`/chat/channels/${channelId}/messages`, { tok: owner, org: ACME });
    expect(read.status).toBe(403);
    const post = await h.call(`/chat/channels/${channelId}/messages`, {
      tok: owner, org: ACME, method: 'POST', body: { body: 'intruding' },
    });
    expect(post.status).toBe(403);
  });

  it('members post and read messages; a mention notifies the mentioned member', async () => {
    const eng = await h.token(ENGINEER);
    const worker = await h.token(WORKER);

    const post = await h.call(`/chat/channels/${channelId}/messages`, {
      tok: eng, org: ACME, method: 'POST', body: { body: 'Morning @worker — pour at 9', mentions: [WORKER] },
    });
    expect(post.status).toBe(201);

    const msgs = await h.call(`/chat/channels/${channelId}/messages`, { tok: worker, org: ACME });
    expect(msgs.status).toBe(200);
    expect(((await msgs.json()) as { data: Message[] }).data.some((m) => m.sender_id === ENGINEER)).toBe(true);

    const notifs = await h.call('/notifications', { tok: worker, org: ACME });
    const list = (await notifs.json()) as { data: { type: string; payload: { channelId?: string } }[] };
    expect(list.data.some((n) => n.type === 'chat.mention' && n.payload.channelId === channelId)).toBe(true);
  });

  it('unread count + read receipt: worker has unread, then marks read', async () => {
    const worker = await h.token(WORKER);
    const mine = (await channels(worker)).data.find((c) => c.id === channelId)!;
    expect(mine.unread ?? 0).toBeGreaterThan(0);

    const read = await h.call(`/chat/channels/${channelId}/read`, { tok: worker, org: ACME, method: 'POST' });
    expect(read.status).toBe(201);
    const after = (await channels(worker)).data.find((c) => c.id === channelId)!;
    expect(after.unread).toBe(0);
  });

  it('a member can add another member, who then gains access', async () => {
    const eng = await h.token(ENGINEER);
    const add = await h.call(`/chat/channels/${channelId}/members`, {
      tok: eng, org: ACME, method: 'POST', body: { userId: OWNER },
    });
    expect([200, 201]).toContain(add.status);
    // owner is now a member and can read
    const read = await h.call(`/chat/channels/${channelId}/messages`, { tok: await h.token(OWNER), org: ACME });
    expect(read.status).toBe(200);
  });

  it('another tenant sees none of this org’s channels [§15.17]', async () => {
    const g = await h.call('/chat/channels', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(g.status).toBe(200);
    expect(((await g.json()) as { data: Channel[] }).data.some((c) => c.id === channelId)).toBe(false);
  });
});
