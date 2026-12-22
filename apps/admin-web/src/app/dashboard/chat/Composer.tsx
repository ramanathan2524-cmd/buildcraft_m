'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { discardChatFile, postChatMessage, uploadChatFile, type ChatPerson } from '@/lib/api';
import { activeMention, EVERYONE, taggedIn } from './mentions';
import { ACCEPT, chatFileType, clock, fileSize } from './files';
import { useRecorder, type Recording } from './useRecorder';

interface Pending { key: number; name: string; size: number; preview?: string; id?: string; error?: string }
let nextKey = 1;

export function Composer({ orgId, channelId, direct, people, memberIds, onSent, onError }: {
  orgId: string; channelId: string; direct: boolean; people: ChatPerson[]; memberIds: Set<string>;
  onSent: (notTagged: string[]) => void; onError: (message: string | null) => void;
}) {
  const [draft, setDraft] = useState('');
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<ChatPerson[]>([]);
  const [files, setFiles] = useState<Pending[]>([]);
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  // Drop unsent files when leaving the channel (the parent remounts this per channel).
  const filesRef = useRef(files);
  filesRef.current = files;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      filesRef.current.forEach((f) => {
        if (f.preview) URL.revokeObjectURL(f.preview);
        if (f.id) void discardChatFile(orgId, f.id).catch(() => undefined);
      });
    };
  }, [orgId]);

  const upload = useCallback(async (blob: Blob, name: string, type: string, durationMs?: number) => {
    const key = nextKey++;
    const preview = durationMs != null ? URL.createObjectURL(blob) : undefined;
    setFiles((f) => [...f, { key, name, size: blob.size, preview }]);
    try {
      const { id } = await uploadChatFile(orgId, channelId, blob, name, type, durationMs);
      // Removed, or the channel was left, while it was still uploading.
      if (!alive.current || !filesRef.current.some((f) => f.key === key)) {
        await discardChatFile(orgId, id).catch(() => undefined);
        return;
      }
      setFiles((f) => f.map((x) => (x.key === key ? { ...x, id } : x)));
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Upload failed';
      setFiles((f) => f.map((x) => (x.key === key ? { ...x, error } : x)));
    }
  }, [orgId, channelId]);

  const onRecorded = useCallback((r: Recording) => { void upload(r.blob, r.filename, r.type, r.durationMs); }, [upload]);
  const recorder = useRecorder(onRecorded, onError);

  function addFiles(list: Iterable<File>) {
    onError(null);
    const chosen = [...list];
    if (files.length + chosen.length > 10) { onError('Send at most 10 files in one message.'); return; }
    for (const file of chosen) {
      try { void upload(file, file.name, chatFileType(file.name)); }
      catch (err) { onError((err as Error).message); }
    }
  }
  function removeFile(f: Pending) {
    setFiles((all) => all.filter((x) => x.key !== f.key));
    if (f.preview) URL.revokeObjectURL(f.preview);
    if (f.id) void discardChatFile(orgId, f.id).catch(() => undefined);
  }

  const mention = dismissed ? null : activeMention(draft, cursor);
  const query = mention?.query;
  const options = useMemo(() => {
    if (query === undefined) return [];
    const everyone: ChatPerson = { id: EVERYONE, name: EVERYONE, role: 'All in this channel' };
    return [...people, everyone].filter((p) => p.name.toLowerCase().includes(query)).slice(0, 8);
  }, [query, people]);

  function choose(p: ChatPerson) {
    if (!mention) return;
    const before = `${draft.slice(0, mention.start)}@${p.name} `;
    setDraft(before + draft.slice(cursor).replace(/^ /, ''));
    setCursor(before.length);
    if (p.id !== EVERYONE) setPicked((all) => (all.some((x) => x.id === p.id) ? all : [...all, p]));
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(before.length, before.length);
    });
  }

  const tagged = useMemo(() => taggedIn(draft, picked), [draft, picked]);
  const outsiders = tagged.people.filter((p) => !memberIds.has(p.id));
  const uploading = files.some((f) => !f.id && !f.error);
  const ready = files.filter((f) => f.id);
  const canSend = !sending && !uploading && !recorder.recording && !files.some((f) => f.error) && (!!draft.trim() || ready.length > 0);

  async function send() {
    if (!canSend) return;
    setSending(true);
    onError(null);
    try {
      const { notTagged } = await postChatMessage(orgId, channelId, {
        body: draft.trim(), mentions: tagged.people.map((p) => p.id), mentionAll: tagged.all,
        addMentioned: true, attachmentIds: ready.map((f) => f.id!),
      });
      files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      setDraft(''); setCursor(0); setPicked([]); setFiles([]);
      onSent(notTagged);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to send');
    } finally {
      setSending(false);
      input.current?.focus();
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return; // Tamil and other input methods use Enter to confirm
    if (options.length) {
      const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (move) { e.preventDefault(); setHighlight((h) => (h + move + options.length) % options.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(options[Math.min(highlight, options.length - 1)]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
  }

  return (
    <div style={{ position: 'relative' }} onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
      {options.length > 0 && (
        <ul className="chat-people" role="listbox" aria-label="Tag someone" id="chat-people">
          {options.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === highlight} className={i === highlight ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); choose(p); }} onMouseEnter={() => setHighlight(i)}>
              <strong>{p.name}</strong>
              <span className="bc-muted">
                {p.id !== EVERYONE && !memberIds.has(p.id) ? 'Not in this channel' : p.role}
              </span>
            </li>
          ))}
        </ul>
      )}
      {outsiders.length > 0 && (
        <p className="chat-note">
          {direct
            ? `${outsiders.map((p) => p.name).join(', ')} cannot be tagged in a direct chat.`
            : `${outsiders.map((p) => p.name).join(', ')} will be added to this channel and can read earlier messages.`}
        </p>
      )}
      {files.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          {files.map((f) => (
            <div key={f.key} className="chat-pending">
              {f.preview ? <audio src={f.preview} controls aria-label="Your voice message" /> : <strong>{f.name}</strong>}
              <span className={f.error ? 'bc-error' : 'bc-muted'} style={{ fontSize: 12 }}>
                {f.error ?? (f.id ? fileSize(f.size) : 'Uploading…')}
              </span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => removeFile(f)}>×</button>
            </div>
          ))}
        </div>
      )}
      {recorder.recording ? (
        <div className="chat-bar" role="status">
          <span className="chat-dot" /> Recording {clock(recorder.elapsed)}
          <button type="button" className="bc-btn chat-plain" style={{ marginLeft: 'auto' }} onClick={recorder.cancel}>Cancel</button>
          <button type="button" className="bc-btn" onClick={recorder.stop}>Done</button>
        </div>
      ) : (
        <form className="chat-bar" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input ref={picker} type="file" multiple hidden accept={ACCEPT}
            onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="bc-btn chat-plain" onClick={() => picker.current?.click()}>Attach</button>
          <button type="button" className="bc-btn chat-plain" onClick={() => { onError(null); void recorder.start(); }}>Voice</button>
          <textarea ref={input} className="bc-input" rows={1} maxLength={4000} value={draft}
            placeholder="Message. Type @ to tag someone" aria-label="Message"
            aria-controls={options.length ? 'chat-people' : undefined}
            onChange={(e) => { setDraft(e.target.value); setCursor(e.target.selectionStart); setHighlight(0); setDismissed(false); }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
            onKeyDown={onKeyDown} />
          <button className="bc-btn" disabled={!canSend}>{sending ? 'Sending…' : 'Send'}</button>
        </form>
      )}
    </div>
  );
}
