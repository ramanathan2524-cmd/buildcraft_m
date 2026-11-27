'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createChatChannel,
  listChatChannels,
  listChatMessages,
  markChatRead,
  postChatMessage,
  type ChatChannel,
  type ChatMessage,
} from '@/lib/api';

export default function ChatPage() {
  const { activeOrg } = useOrg();
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadChannels = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const cs = await listChatChannels(activeOrg.id);
      setChannels(cs);
      setSelected((cur) => cur ?? cs[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load channels');
    }
  }, [activeOrg]);

  const loadMessages = useCallback(async () => {
    if (!activeOrg || !selected) return;
    try {
      const m = await listChatMessages(activeOrg.id, selected);
      setMessages([...m].reverse());
      await markChatRead(activeOrg.id, selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages');
    }
  }, [activeOrg, selected]);

  useEffect(() => { void loadChannels(); }, [loadChannels]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !draft.trim()) return;
    try {
      await postChatMessage(activeOrg.id, selected, draft.trim());
      setDraft('');
      await loadMessages();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to send'); }
  }

  async function createChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !newName.trim()) return;
    try {
      const c = await createChatChannel(activeOrg.id, { name: newName.trim(), type: 'group' });
      setNewName('');
      await loadChannels();
      setSelected(c.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs chat:manage)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Chat</h1>
      {error && <p className="bc-error">{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 16, alignItems: 'start' }}>
        <div className="bc-card">
          <form onSubmit={createChannel} style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            <input className="bc-input" placeholder="New channel" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="bc-btn" disabled={!newName.trim()}>+</button>
          </form>
          <div style={{ display: 'grid', gap: 6 }}>
            {channels.length === 0 ? (
              <p className="bc-muted" style={{ margin: 0 }}>No channels.</p>
            ) : channels.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelected(c.id)}
                style={{
                  textAlign: 'left', border: 0, cursor: 'pointer', borderRadius: 8, padding: '8px 10px',
                  background: selected === c.id ? 'rgba(35,134,116,0.12)' : 'transparent', fontWeight: 600,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}
              >
                <span># {c.name ?? c.type}</span>
                {(c.unread ?? 0) > 0 && <span className="bc-chip">{c.unread}</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="bc-card" style={{ minHeight: 360, display: 'flex', flexDirection: 'column' }}>
          {!selected ? (
            <p className="bc-muted">Select a channel.</p>
          ) : (
            <>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {messages.length === 0 ? (
                  <p className="bc-muted">No messages yet.</p>
                ) : messages.map((m) => (
                  <div key={m.id} style={{ borderBottom: '1px solid var(--bc-border)', paddingBottom: 6 }}>
                    <div style={{ fontSize: 12 }} className="bc-muted">
                      {m.sender_id ? `${m.sender_id.slice(0, 8)}…` : 'system'} · {new Date(m.created_at).toLocaleTimeString()}
                    </div>
                    <div>{m.body}</div>
                  </div>
                ))}
              </div>
              <form onSubmit={send} style={{ display: 'flex', gap: 8 }}>
                <input className="bc-input" placeholder="Message…" value={draft} onChange={(e) => setDraft(e.target.value)} />
                <button className="bc-btn" disabled={!draft.trim()}>Send</button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
