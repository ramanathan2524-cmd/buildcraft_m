'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  answerRfi,
  createRfi,
  listProjects,
  listRfis,
  updateRfi,
  type Project,
  type Rfi,
} from '@/lib/api';

export default function RfisPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [rfis, setRfis] = useState<Rfi[]>([]);
  const [subject, setSubject] = useState('');
  const [question, setQuestion] = useState('');
  const [priority, setPriority] = useState('medium');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => {
      setProjects(p);
      setProjectId((cur) => cur || p[0]?.id || '');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      setRfis(await listRfis(activeOrg.id, projectId));
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load RFIs'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  async function raise(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || subject.trim().length < 2 || question.trim().length < 2) return;
    try {
      await createRfi(activeOrg.id, { projectId, subject: subject.trim(), question: question.trim(), priority });
      setSubject(''); setQuestion('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to raise RFI'); }
  }

  async function answer(r: Rfi) {
    if (!activeOrg) return;
    const a = window.prompt('Answer:');
    if (!a) return;
    try { await answerRfi(activeOrg.id, r.id, a, r.version); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs rfi:answer)'); await load(); }
  }
  async function setStatus(r: Rfi, status: string) {
    if (!activeOrg) return;
    try { await updateRfi(activeOrg.id, r.id, { status }, r.version); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>RFIs</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="rp">Project</label>
        <select id="rp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {projectId && (
        <form onSubmit={raise} className="bc-card">
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}><label className="bc-label" htmlFor="rs">Subject</label><input id="rs" className="bc-input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div><label className="bc-label" htmlFor="rpri">Priority</label>
              <select id="rpri" className="bc-input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['low', 'medium', 'high'].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
          </div>
          <label className="bc-label" htmlFor="rq" style={{ marginTop: 8 }}>Question</label>
          <textarea id="rq" className="bc-input" style={{ minHeight: 64 }} value={question} onChange={(e) => setQuestion(e.target.value)} />
          <button className="bc-btn" style={{ marginTop: 8 }} disabled={subject.trim().length < 2 || question.trim().length < 2}>Raise RFI</button>
        </form>
      )}

      <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
        {rfis.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No RFIs.</p></div>
        ) : rfis.map((r) => (
          <div key={r.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div><strong>{r.number}</strong> — {r.subject} <span className="bc-chip" style={{ marginLeft: 6 }}>{r.priority}</span></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="bc-chip">{r.status}</span>
                {r.status === 'open' && <button className="bc-btn" onClick={() => answer(r)}>Answer</button>}
                {r.status !== 'closed' && <button className="bc-btn" style={{ background: 'var(--bc-primary)' }} onClick={() => setStatus(r, 'closed')}>Close</button>}
                {r.status === 'closed' && <button className="bc-btn" onClick={() => setStatus(r, 'open')}>Reopen</button>}
              </div>
            </div>
            <div className="bc-muted" style={{ fontSize: 13, marginTop: 6 }}>{r.question}</div>
            {r.answer && <div style={{ marginTop: 6 }}><strong>Answer:</strong> {r.answer}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}
