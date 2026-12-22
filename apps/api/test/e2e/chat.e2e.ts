/**
 * HTTP e2e for chat: channel creation + membership-gated access (RLS), messages,
 * mentions → notifications, read receipts / unread counts, non-member denial, and
 * cross-tenant isolation. (Live fan-out is Supabase Realtime — hosted.)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';
import { InMemoryStorage } from './in-memory-storage';
import { STORAGE_PORT } from '../../src/modules/media/storage/storage.port';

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
interface Message {
  id: string; body: string; sender_id: string | null; sender_name: string | null; mention_all: boolean;
  mentions: { id: string; name: string }[];
  attachments: { id: string; kind: string; filename: string; duration_ms: number | null }[];
  notTagged?: string[];
}
interface Reserved { id: string; kind: string; upload: { bucket: string; path: string } }

d('HTTP e2e — chat', () => {
  let h: E2EHarness;
  let channelId: string;
  const storage = new InMemoryStorage();
  beforeAll(async () => {
    h = await createHarness({ overrides: [{ token: STORAGE_PORT, value: storage }] });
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

  const json = async <T>(r: Response) => ((await r.json()) as { data: T }).data;
  async function newChannel(tok: string, body: object = {}) {
    return (await json<Channel>(await h.call('/chat/channels', {
      tok, org: ACME, method: 'POST', body: { name: 'Fresh', ...body },
    }))).id;
  }
  async function upload(tok: string, ch: string, body: { contentType: string; byteSize: number; filename: string; durationMs?: number }) {
    const res = await h.call(`/chat/channels/${ch}/attachments`, { tok, org: ACME, method: 'POST', body });
    expect(res.status).toBe(201);
    const r = await json<Reserved>(res);
    storage.put(r.upload.bucket, r.upload.path, { size: body.byteSize, contentType: body.contentType.split(';')[0] });
    return r;
  }
  const post = (tok: string, ch: string, body: object) =>
    h.call(`/chat/channels/${ch}/messages`, { tok, org: ACME, method: 'POST', body });

  it('any chat user can list everyone who can be tagged; people without chat are left out', async () => {
    const people = await json<{ id: string; name: string }[]>(
      await h.call('/chat/people', { tok: await h.token(WORKER), org: ACME }),
    );
    const ids = people.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([OWNER, ENGINEER, WORKER]));
    expect(ids).not.toContain(CLIENT);
    expect(ids).not.toContain(GLOBEX_OWNER);
  });

  it('tagging someone outside the channel adds and notifies them, only when asked to', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const ch = await newChannel(eng, { memberIds: [WORKER] });

    const without = await json<Message>(await post(eng, ch, { body: 'hi', mentions: [OWNER] }));
    expect(without.notTagged).toEqual([OWNER]);
    expect((await h.call(`/chat/channels/${ch}/messages`, { tok: owner, org: ACME })).status).toBe(403);

    // A worker cannot manage channels but can still tag anyone.
    const res = await post(await h.token(WORKER), ch, { body: 'please look', mentions: [OWNER], addMentioned: true });
    const msg = await json<Message>(res);
    expect(msg.notTagged).toEqual([]);
    expect(msg.mentions).toEqual([{ id: OWNER, name: 'Asha (Acme Owner)' }]);
    expect(msg.sender_name).toBe('Devi (Acme Worker)');
    expect((await h.call(`/chat/channels/${ch}/messages`, { tok: owner, org: ACME })).status).toBe(200);
    const notes = await json<{ type: string; payload: { messageId?: string; senderName?: string } }[]>(
      await h.call('/notifications', { tok: owner, org: ACME }),
    );
    expect(notes.find((n) => n.payload.messageId === msg.id)?.payload.senderName).toBe('Devi (Acme Worker)');
  });

  it('tagging never adds a stranger, someone without chat, or a third person to a direct chat', async () => {
    const eng = await h.token(ENGINEER);
    const ch = await newChannel(eng);
    const msg = await json<Message>(await post(eng, ch, { body: 'x', mentions: [CLIENT, GLOBEX_OWNER], addMentioned: true }));
    expect(msg.mentions).toEqual([]);
    expect(msg.notTagged?.sort()).toEqual([CLIENT, GLOBEX_OWNER].sort());
    const direct = await newChannel(eng, { type: 'direct', memberIds: [WORKER] });
    const d2 = await json<Message>(await post(eng, direct, { body: 'x', mentions: [OWNER], addMentioned: true }));
    expect(d2.notTagged).toEqual([OWNER]);
  });

  it('tagging everyone notifies each member once', async () => {
    const eng = await h.token(ENGINEER);
    const ch = await newChannel(eng, { memberIds: [WORKER, OWNER] });
    const msg = await json<Message>(await post(eng, ch, { body: 'all hands', mentionAll: true, mentions: [WORKER] }));
    expect(msg.mention_all).toBe(true);
    for (const u of [WORKER, OWNER]) {
      const notes = await json<{ payload: { messageId?: string } }[]>(
        await h.call('/notifications', { tok: await h.token(u), org: ACME }),
      );
      expect(notes.filter((n) => n.payload.messageId === msg.id)).toHaveLength(1);
    }
  });

  it('sends a file and a voice message that only channel members can open', async () => {
    const eng = await h.token(ENGINEER);
    const worker = await h.token(WORKER);
    const owner = await h.token(OWNER);
    const ch = await newChannel(eng, { memberIds: [WORKER] });
    const pdf = await upload(eng, ch, { contentType: 'application/pdf', byteSize: 900, filename: 'plan.pdf' });
    const voice = await upload(eng, ch, { contentType: 'audio/webm;codecs=opus', byteSize: 500, filename: 'voice.webm', durationMs: 4200 });
    expect(voice.kind).toBe('audio');

    // Not sendable before it is confirmed, and invisible to others until sent.
    expect((await post(eng, ch, { attachmentIds: [pdf.id] })).status).toBe(400);
    for (const a of [pdf, voice]) {
      expect((await h.call(`/chat/attachments/${a.id}/finalize`, { tok: eng, org: ACME, method: 'POST' })).status).toBe(201);
    }
    expect((await h.call(`/chat/attachments/${pdf.id}/url`, { tok: worker, org: ACME })).status).toBe(404);
    // Someone else cannot send my file.
    expect((await post(worker, ch, { attachmentIds: [pdf.id] })).status).toBe(400);

    const sent = await json<Message>(await post(eng, ch, { attachmentIds: [pdf.id, voice.id] }));
    expect(sent.attachments.map((a) => a.filename).sort()).toEqual(['plan.pdf', 'voice.webm']);
    expect(sent.attachments.find((a) => a.kind === 'audio')?.duration_ms).toBe(4200);
    expect((await h.call(`/chat/attachments/${pdf.id}/url`, { tok: worker, org: ACME })).status).toBe(200);
    expect((await h.call(`/chat/attachments/${pdf.id}/url`, { tok: owner, org: ACME })).status).toBe(404);
    // Sent files cannot be re-sent or withdrawn through the unsent route.
    expect((await post(eng, ch, { attachmentIds: [pdf.id] })).status).toBe(400);
    expect((await h.call(`/chat/attachments/${pdf.id}`, { tok: eng, org: ACME, method: 'DELETE' })).status).not.toBe(200);
  });

  it('refuses unsafe types, oversized files, mismatches, outsiders and empty messages', async () => {
    const eng = await h.token(ENGINEER);
    const ch = await newChannel(eng);
    const reserve = (tok: string, body: object) =>
      h.call(`/chat/channels/${ch}/attachments`, { tok, org: ACME, method: 'POST', body });
    expect((await reserve(eng, { contentType: 'text/html', byteSize: 10, filename: 'x.html' })).status).toBe(400);
    expect((await reserve(eng, { contentType: 'image/svg+xml', byteSize: 10, filename: 'x.svg' })).status).toBe(400);
    expect((await reserve(eng, { contentType: 'audio/mp4', byteSize: 99_999_999, filename: 'x.m4a' })).status).toBe(400);
    expect((await reserve(await h.token(OWNER), { contentType: 'image/png', byteSize: 10, filename: 'x.png' })).status).toBe(403);
    expect((await post(eng, ch, { body: '   ' })).status).toBe(400);

    const bad = await json<Reserved>(await reserve(eng, { contentType: 'image/png', byteSize: 10, filename: 'x.png' }));
    storage.put(bad.upload.bucket, bad.upload.path, { size: 11, contentType: 'image/png' });
    expect((await h.call(`/chat/attachments/${bad.id}/finalize`, { tok: eng, org: ACME, method: 'POST' })).status).toBe(400);
    expect(storage.has(bad.upload.bucket, bad.upload.path)).toBe(false);
  });

  it('chat files count towards plan storage even for people outside the channel', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    const used = async () =>
      (await json<{ storage: { usedBytes: number } }>(await h.call('/subscription', { tok: owner, org: ACME }))).storage.usedBytes;
    const ch = await newChannel(eng);
    const before = await used();
    await upload(eng, ch, { contentType: 'image/png', byteSize: 12_345, filename: 'a.png' });
    expect((await used()) - before).toBe(12_345);
  });

  it('another tenant sees none of this org’s channels [§15.17]', async () => {
    const g = await h.call('/chat/channels', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(g.status).toBe(200);
    expect(((await g.json()) as { data: Channel[] }).data.some((c) => c.id === channelId)).toBe(false);
  });
});
