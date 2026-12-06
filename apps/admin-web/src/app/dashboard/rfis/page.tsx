'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  answerRfi,
  createRfi,
  listProjects,
  listRfiResponseDue,
  listRfis,
  updateRfi,
  type Project,
  type Rfi,
  type RfiResponse,
  type RfiWorklistItem,
} from '@/lib/api';

/** Colour + label for an RFI's response state. */
function responseChip(resp: RfiResponse | undefined): { label: string; bg: string } | null {
  if (!resp) return null;
  switch (resp.state) {
    case 'overdue': return { label: `Overdue ${Math.abs(resp.daysRemaining ?? 0)}d`, bg: '#b23b3b' };
    case 'due_soon': return { label: resp.daysRemaining === 0 ? 'Due today' : `Due in ${resp.daysRemaining}d`, bg: '#8a6d1f' };
    case 'on_track': return { label: `Due in ${resp.daysRemaining}d`, bg: '#1f7a4d' };
    case 'answered': return resp.answeredLate ? { label: 'Answered late', bg: '#c2570f' } : { label: 'Answered', bg: '#1f7a4d' };
    default: return null; // no_due_date / closed → no chip
  }
}

export default function RfisPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [rfis, setRfis] = useState<Rfi[]>([]);
  const [subject, setSubject] = useState('');
  const [question, setQuestion] = useState('');
  const [priority, setPriority] = useState('medium');
  const [dueDate, setDueDate] = useState('');
  const [worklist, setWorklist] = useState<RfiWorklistItem[]>([]);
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
      setWorklist(await listRfiResponseDue(activeOrg.id, { projectId }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load RFIs'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  async function raise(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || subject.trim().length < 2 || question.trim().length < 2) return;
    try {
      await createRfi(activeOrg.id, { projectId, subject: subject.trim(), question: question.trim(), priority, dueDate: dueDate || undefined });
      setSubject(''); setQuestion(''); setDueDate('');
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

      {worklist.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
            <div style={{ fontWeight: 700 }}>Response due</div>
            {worklist.some((i) => i.state === 'overdue') && (
              <span className="bc-chip" style={{ background: '#b23b3b', color: '#fff' }}>{worklist.filter((i) => i.state === 'overdue').length} overdue</span>
            )}
            {worklist.some((i) => i.state === 'due_soon') && (
              <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff' }}>{worklist.filter((i) => i.state === 'due_soon').length} due soon</span>
            )}
            <span className="bc-muted" style={{ fontSize: 13 }}>worst first</span>
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            {worklist.map((i) => (
              <div key={i.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="bc-chip" style={{ background: i.state === 'overdue' ? '#b23b3b' : '#8a6d1f', color: '#fff', minWidth: 92, textAlign: 'center' }}>
                  {i.state === 'overdue' ? `Overdue ${Math.abs(i.daysRemaining)}d` : i.daysRemaining === 0 ? 'Due today' : `Due in ${i.daysRemaining}d`}
                </span>
                <span className="bc-muted" style={{ fontSize: 12, width: 64 }}>{i.number}</span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.subject}</span>
                <span className="bc-muted" style={{ fontSize: 12 }}>{i.dueDate}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {projectId && (
        <form onSubmit={raise} className="bc-card">
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}><label className="bc-label" htmlFor="rs">Subject</label><input id="rs" className="bc-input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div><label className="bc-label" htmlFor="rpri">Priority</label>
              <select id="rpri" className="bc-input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['low', 'medium', 'high'].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
            <div><label className="bc-label" htmlFor="rdue">Response due</label>
              <input id="rdue" type="date" className="bc-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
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
                {(() => { const c = responseChip(r.response); return c ? <span className="bc-chip" style={{ background: c.bg, color: '#fff' }}>{c.label}</span> : null; })()}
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
