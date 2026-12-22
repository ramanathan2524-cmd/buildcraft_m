'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface Recording { blob: Blob; type: string; filename: string; durationMs: number }

const MAX_MS = 10 * 60_000;
// AAC first: it plays on every phone. WebM is what older Chrome and Firefox can record.
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

/** Records one voice message at a time. `onDone` is not called when the recording is cancelled. */
export function useRecorder(onDone: (r: Recording) => void, onError: (message: string) => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const starting = useRef(false);
  const mounted = useRef(true);

  const finish = useCallback((save: boolean) => {
    keep.current = save;
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);
  // Leaving the page must release the microphone.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; finish(false); };
  }, [finish]);

  const start = useCallback(async () => {
    if (starting.current || recorder.current?.state === 'recording') return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onError('This browser cannot record audio. The page must be opened over https.');
      return;
    }
    starting.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream.getTracks().forEach((t) => t.stop());
      if (!mounted.current) { release(); return; }
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      const began = Date.now();
      const timer = setInterval(() => {
        setElapsed(Date.now() - began);
        if (Date.now() - began >= MAX_MS) finish(true);
      }, 250);
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        clearInterval(timer);
        release();
        setRecording(false);
        const type = (r.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunks, { type });
        if (!keep.current) return;
        if (!blob.size) { onError('Nothing was recorded. Check your microphone.'); return; }
        const ext = type === 'audio/mp4' ? 'm4a' : type === 'audio/ogg' ? 'ogg' : 'webm';
        onDone({ blob, type, filename: `voice-message.${ext}`, durationMs: Date.now() - began });
      };
      recorder.current = r;
      setElapsed(0);
      r.start();
      setRecording(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      onError(
        name === 'NotAllowedError' ? 'Allow the microphone in your browser to record a voice message.'
        : name === 'NotFoundError' ? 'No microphone was found.'
        : 'Recording could not start.',
      );
    } finally {
      starting.current = false;
    }
  }, [finish, onDone, onError]);

  return { recording, elapsed, start, stop: () => finish(true), cancel: () => finish(false) };
}
