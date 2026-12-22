'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createChatChannel, getChatMembers, getMyPermissions, listChatChannels, listChatMessages, listChatPeople, markChatRead,
  type ChatChannel, type ChatMessage, type ChatPerson,
} from '@/lib/api';
import { Attachment } from './Attachment';
import { Composer } from './Composer';
import { EVERYONE, splitMentions } from './mentions';
import './chat.css';

const POLL_MS = 4000;
const PAGE = 50;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function ChatPage() {
  const { activeOrg } = useOrg();
  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;
  return <Chat key={activeOrg.id} orgId={activeOrg.id} />;
}

function Chat({ orgId }: { orgId: string }) {
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadChannels = useCallback(async () => {
    try {
      const cs = await listChatChannels(orgId);
      setChannels(cs);
      setSelected((cur) => cur ?? cs[0]?.id ?? null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load channels'); }
  }, [orgId]);

  useEffect(() => {
    void loadChannels();
    listChatPeople(orgId).then(setPeople).catch(() => undefined);
    getMyPermissions(orgId).then((p) => setCanManage(p.includes('chat:manage'))).catch(() => undefined);
    const t = setInterval(() => { if (!document.hidden) void loadChannels(); }, POLL_MS * 4);
    return () => clearInterval(t);
  }, [orgId, loadChannels]);

  async function createChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const c = await createChatChannel(orgId, { name: newName.trim(), type: 'group' });
      setNewName('');
      await loadChannels();
      setSelected(c.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create the channel'); }
  }

  const channel = channels.find((c) => c.id === selected);
  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Chat</h1>
      {error && <p className="bc-error" role="alert">{error}</p>}
      <div className="chat-grid">
        <div className="bc-card">
          {canManage && (
            <form onSubmit={createChannel} style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              <input className="bc-input" placeholder="New channel" aria-label="New channel name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <button className="bc-btn" disabled={!newName.trim()}>Add</button>
            </form>
          )}
          {channels.length === 0 && (
            <p className="bc-muted" style={{ margin: 0 }}>{canManage ? 'No channels yet. Add the first one above.' : 'You are not in a channel yet. Someone can add you by tagging you.'}</p>
          )}
          {channels.map((c) => (
            <button key={c.id} onClick={() => { setSelected(c.id); setError(null); }} className={`chat-channel${selected === c.id ? ' on' : ''}`}>
              <span># {c.name ?? c.type}</span>
              {(c.unread ?? 0) > 0 && selected !== c.id && <span className="bc-chip">{c.unread}</span>}
            </button>
          ))}
        </div>
        <div className="bc-card chat-thread">
          {channel
            ? <Thread key={channel.id} orgId={orgId} channel={channel} people={people} onError={setError} />
            : <p className="bc-muted">Select a channel.</p>}
        </div>
      </div>
    </section>
  );
}

function Thread({ orgId, channel, people, onError }: {
  orgId: string; channel: ChatChannel; people: ChatPerson[]; onError: (m: string | null) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [members, setMembers] = useState<{ user_id: string; name: string }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastSeen = useRef<string | null>(null);

  const loadMembers = useCallback(
    () => getChatMembers(orgId, channel.id).then(setMembers).catch(() => undefined), [orgId, channel.id],
  );
  const refresh = useCallback(async () => {
    const page = (await listChatMessages(orgId, channel.id)).reverse();
    setMessages((cur) => {
      if (!cur) { setHasOlder(page.length === PAGE); return page; }
      if (page.at(-1)?.id === cur.at(-1)?.id) return cur; // nothing new: keep players from restarting
      const known = new Set(cur.map((m) => m.id));
      const fresh = page.filter((m) => !known.has(m.id));
      // More than a page arrived while away: restart from the newest page rather than leave a gap.
      if (fresh.length === page.length && page.length === PAGE) { setHasOlder(true); return page; }
      return [...cur, ...fresh];
    });
    const newest = page.at(-1)?.id ?? null;
    if (newest !== lastSeen.current) {
      lastSeen.current = newest;
      await markChatRead(orgId, channel.id);
    }
  }, [orgId, channel.id]);

  useEffect(() => {
    refresh().catch((err) => onError(err instanceof Error ? err.message : 'Failed to load messages'));
    void loadMembers();
    // A missed poll is retried on the next one, so it is not reported.
    const t = setInterval(() => { if (!document.hidden) refresh().catch(() => undefined); }, POLL_MS);
    return () => clearInterval(t);
  }, [refresh, loadMembers, onError]);

  useLayoutEffect(() => {
    if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  async function older() {
    if (!messages?.length) return;
    try {
      const page = (await listChatMessages(orgId, channel.id, messages[0].created_at)).reverse();
      setHasOlder(page.length === PAGE);
      setMessages((cur) => {
        const known = new Set(cur?.map((m) => m.id));
        return [...page.filter((m) => !known.has(m.id)), ...(cur ?? [])];
      });
    } catch (err) { onError(err instanceof Error ? err.message : 'Failed to load messages'); }
  }

  const memberIds = useMemo(() => new Set(members.map((m) => m.user_id)), [members]);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Someone';

  return (
    <>
      <p className="bc-muted chat-members">{members.map((m) => m.name).join(', ')}</p>
      <div ref={list} className="chat-messages" role="log" aria-label="Messages"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {hasOlder && <button className="bc-btn chat-plain" onClick={() => void older()}>Show older messages</button>}
        {messages === null ? <p className="bc-muted">Loading…</p>
          : messages.length === 0 ? <p className="bc-muted">No messages yet.</p>
          : messages.map((m) => (
            <article key={m.id} className="chat-message">
              <div><strong>{m.sender_name ?? 'System'}</strong> <span className="bc-muted" style={{ fontSize: 12 }}>{when(m.created_at)}</span></div>
              {m.body && (
                <div className="chat-body">
                  {splitMentions(m.body, [...m.mentions.map((p) => p.name), ...(m.mention_all ? [EVERYONE] : [])])
                    .map((part, i) => (part.tag ? <span key={i} className="chat-tag">{part.text}</span> : part.text))}
                </div>
              )}
              {m.attachments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {m.attachments.map((f) => <Attachment key={f.id} orgId={orgId} file={f} />)}
                </div>
              )}
            </article>
          ))}
      </div>
      {note && <p className="chat-note">{note}</p>}
      <Composer orgId={orgId} channelId={channel.id} direct={channel.type === 'direct'} people={people} memberIds={memberIds} onError={onError}
        onSent={(notTagged) => {
          setNote(notTagged.length ? `Sent, but ${notTagged.map(nameOf).join(', ')} could not be added to this channel, so they were not told.` : null);
          atBottom.current = true;
          void refresh().catch(() => undefined);
          void loadMembers();
        }} />
    </>
  );
}
