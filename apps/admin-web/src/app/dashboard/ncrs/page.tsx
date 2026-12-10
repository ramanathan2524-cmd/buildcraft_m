'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createNcr,
  getNcr,
  listNcrs,
  listNcrCloseDue,
  listProjects,
  updateNcr,
  type Ncr,
  type NcrWorklistItem,
  type Project,
} from '@/lib/api';

const SEV_LABEL: Record<string, string> = { minor: 'Minor', major: 'Major', critical: 'Critical' };
const SRC_LABEL: Record<string, string> = { inspection: 'Inspection', survey: 'Survey', audit: 'Audit', observation: 'Observation', other: 'Other' };
const DISPO_LABEL: Record<string, string> = { rework: 'Rework', repair: 'Repair', use_as_is: 'Use as is', scrap: 'Scrap', reject: 'Reject' };

export default function NcrsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [ncrs, setNcrs] = useState<Ncr[]>([]);
  const [worklist, setWorklist] = useState<NcrWorklistItem[]>([]);
  const [sel, setSel] = useState<Ncr | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new NCR
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [severity, setSeverity] = useState<'minor' | 'major' | 'critical'>('major');
  const [source, setSource] = useState<'inspection' | 'survey' | 'audit' | 'observation' | 'other'>('observation');

  // detail editor fields
  const [disposition, setDisposition] = useState('');
  const [rootCause, setRootCause] = useState('');
  const [corrective, setCorrective] = useState('');
  const [preventive, setPreventive] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [rows, due] = await Promise.all([
        listNcrs(activeOrg.id, projectId),
        listNcrCloseDue(activeOrg.id, { projectId }).catch(() => []),
      ]);
      setNcrs(rows);
      setWorklist(due);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSel(null); }, [load]);

  const open = useCallback(async (id: string) => {
    if (!activeOrg) return;
    try {
      const n = await getNcr(activeOrg.id, id);
      setSel(n);
      setDisposition(n.disposition ?? '');
      setRootCause(n.root_cause ?? '');
      setCorrective(n.corrective_action ?? '');
      setPreventive(n.preventive_action ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to open'); }
  }, [activeOrg]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim() || !desc.trim()) return;
    try {
      await createNcr(activeOrg.id, { projectId, title: title.trim(), description: desc.trim(), severity, source });
      setTitle(''); setDesc('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs ncr:create + project membership)'); }
  }

  /** Patch the quality fields (no status change). */
  async function saveFields() {
    if (!activeOrg || !sel) return;
    try {
      const n = await updateNcr(activeOrg.id, sel.id, sel.version, {
        disposition: (disposition || undefined) as never,
        rootCause: rootCause || undefined, correctiveAction: corrective || undefined, preventiveAction: preventive || undefined,
      });
      setSel(n); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Save failed'); await open(sel.id); }
  }

  async function move(status: 'in_progress' | 'resolved' | 'verified' | 'closed' | 'open') {
    if (!activeOrg || !sel) return;
    try {
      // Carry the edited fields along so "Resolve" has its disposition/corrective.
      const n = await updateNcr(activeOrg.id, sel.id, sel.version, {
        status,
        disposition: (disposition || undefined) as never,
        rootCause: rootCause || undefined, correctiveAction: corrective || undefined, preventiveAction: preventive || undefined,
      });
      setSel(n); await load();
    } catch (err) { setError(err instanceof Error ? err.message : `Failed to move to ${status}`); await open(sel.id); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>NCRs — non-conformance reports</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="np">Project</label>
        <select id="np" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {worklist.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
            <div style={{ fontWeight: 700 }}>Close-out due</div>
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
              <div key={i.id} style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }} onClick={() => open(i.id)}>
                <span className="bc-chip" style={{ background: i.state === 'overdue' ? '#b23b3b' : '#8a6d1f', color: '#fff', minWidth: 92, textAlign: 'center' }}>
                  {i.state === 'overdue' ? `Overdue ${Math.abs(i.daysRemaining)}d` : i.daysRemaining === 0 ? 'Due today' : `Due in ${i.daysRemaining}d`}
                </span>
                <span className="bc-muted" style={{ fontSize: 12, width: 64 }}>{i.number}</span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.title}</span>
                <span className="bc-muted" style={{ fontSize: 12 }}>{i.dueDate}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={add} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ minWidth: 180, flex: 1 }}><label className="bc-label" htmlFor="nt">Title</label><input id="nt" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Honeycombing in slab" /></div>
        <div style={{ minWidth: 200, flex: 2 }}><label className="bc-label" htmlFor="nd">Nonconformity</label><input id="nd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What does not conform, and to what" /></div>
        <div><label className="bc-label" htmlFor="nsev">Severity</label>
          <select id="nsev" className="bc-input" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
            {Object.entries(SEV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="nsrc">Source</label>
          <select id="nsrc" className="bc-input" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
            {Object.entries(SRC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <button className="bc-btn" disabled={!title.trim() || !desc.trim()}>Raise NCR</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>NCR register</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {ncrs.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No NCRs.</p></div> : ncrs.map((n) => (
              <div key={n.id} className="bc-card" style={{ cursor: 'pointer', outline: sel?.id === n.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(n.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{n.number}</strong> · {n.title}<div className="bc-muted" style={{ fontSize: 13 }}>{SEV_LABEL[n.severity]} · {SRC_LABEL[n.source]}{n.disposition ? ` · ${DISPO_LABEL[n.disposition]}` : ''}</div></div>
                  <span className="bc-chip">{n.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{sel ? `${sel.number} — disposition & actions` : 'Select an NCR'}</h2>
          {!sel ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick an NCR to record root cause, disposition and corrective/preventive action, then drive it through resolve → verify → close.</p></div>
          ) : (
            <div className="bc-card" style={{ display: 'grid', gap: 10 }}>
              <div className="bc-muted" style={{ fontSize: 13 }}>{sel.description}</div>
              <div>
                <label className="bc-label" htmlFor="nde">Disposition</label>
                <select id="nde" className="bc-input" value={disposition} onChange={(e) => setDisposition(e.target.value)}>
                  <option value="">— choose —</option>
                  {Object.entries(DISPO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div><label className="bc-label" htmlFor="nrc">Root cause</label><input id="nrc" className="bc-input" value={rootCause} onChange={(e) => setRootCause(e.target.value)} /></div>
              <div><label className="bc-label" htmlFor="nca">Corrective action</label><input id="nca" className="bc-input" value={corrective} onChange={(e) => setCorrective(e.target.value)} /></div>
              <div><label className="bc-label" htmlFor="npa">Preventive action</label><input id="npa" className="bc-input" value={preventive} onChange={(e) => setPreventive(e.target.value)} /></div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="bc-chip">{sel.status}</span>
                <button className="bc-btn" onClick={saveFields}>Save</button>
                {sel.status === 'open' && <button className="bc-btn" onClick={() => move('in_progress')}>Start</button>}
                {sel.status === 'in_progress' && <button className="bc-btn" onClick={() => move('resolved')} title="Needs a disposition + corrective action">Resolve</button>}
                {sel.status === 'resolved' && <>
                  <button className="bc-btn" onClick={() => move('verified')} title="Needs ncr:verify; verifier ≠ raiser">Verify</button>
                  <button className="bc-btn" onClick={() => move('in_progress')}>Reopen</button>
                </>}
                {sel.status === 'verified' && <>
                  <button className="bc-btn" onClick={() => move('closed')}>Close</button>
                  <button className="bc-btn" onClick={() => move('in_progress')}>Reopen</button>
                </>}
                {sel.status === 'closed' && <button className="bc-btn" onClick={() => move('in_progress')}>Reopen</button>}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
