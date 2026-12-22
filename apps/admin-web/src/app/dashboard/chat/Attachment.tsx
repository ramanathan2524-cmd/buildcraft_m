'use client';

import { useEffect, useState } from 'react';
import { getChatFileUrl, type ChatAttachment } from '@/lib/api';
import { fileSize } from './files';

/** A sent file. Links expire, so a fresh one is fetched when shown and again if it stops working. */
export function Attachment({ orgId, file }: { orgId: string; file: ChatAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inline = file.kind !== 'document';

  useEffect(() => {
    if (!inline) return;
    let on = true;
    getChatFileUrl(orgId, file.id).then((u) => { if (on) { setUrl(u); setFailed(false); } }).catch(() => on && setFailed(true));
    return () => { on = false; };
  }, [orgId, file.id, inline, attempt]);

  async function download() {
    try {
      const a = document.createElement('a');
      a.href = await getChatFileUrl(orgId, file.id);
      a.rel = 'noopener';
      a.click();
      setFailed(false);
    } catch { setFailed(true); }
  }
  const onError = () => (attempt < 2 ? setAttempt((n) => n + 1) : setFailed(true));

  if (!inline || failed) {
    return (
      <button type="button" className="chat-file" onClick={() => (failed && inline ? setAttempt((n) => n + 1) : void download())}>
        <strong>{file.filename}</strong>
        <span className="bc-muted">{failed ? 'Could not open. Try again' : `${fileSize(file.size_bytes)} · Download`}</span>
      </button>
    );
  }
  if (!url) return <span className="bc-muted">Loading {file.kind}…</span>;
  if (file.kind === 'image') {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer">
        {/* Signed, short-lived URL: next/image cannot optimise it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={file.filename} onError={onError} className="chat-image" />
      </a>
    );
  }
  if (file.kind === 'video') return <video src={url} controls preload="metadata" onError={onError} className="chat-image" />;
  return <audio src={url} controls preload="metadata" onError={onError} aria-label={`Audio: ${file.filename}`} />;
}
