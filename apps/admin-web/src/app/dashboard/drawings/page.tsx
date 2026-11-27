'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addDrawingRevision,
  approveDrawingRevision,
  createDrawing,
  getDrawing,
  listDrawings,
  listProjects,
  type Drawing,
  type DrawingRevision,
  type Project,
} from '@/lib/api';

export default function DrawingsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [open, setOpen] = useState<{ drawing: Drawing; revisions: DrawingRevision[] } | null>(null);
  const [num, setNum] = useState('');
  const [title, setTitle] = useState('');
  const [discipline, setDiscipline] = useState('architectural');
  const [revLabel, setRevLabel] = useState('');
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
      setDrawings(await listDrawings(activeOrg.id, projectId));
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load drawings'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !num.trim() || !title.trim()) return;
    try {
      await createDrawing(activeOrg.id, { projectId, number: num.trim(), title: title.trim(), discipline });
      setNum(''); setTitle('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create'); }
  }

  async function openDrawing(id: string) {
    if (!activeOrg) return;
    try { setOpen(await getDrawing(activeOrg.id, id)); } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
  }
  async function addRev() {
    if (!activeOrg || !open || !revLabel.trim()) return;
    try {
      await addDrawingRevision(activeOrg.id, open.drawing.id, { revision: revLabel.trim() });
      setRevLabel('');
      setOpen(await getDrawing(activeOrg.id, open.drawing.id));
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add revision'); }
  }
  async function approve(revId: string) {
    if (!activeOrg || !open) return;
    try {
      await approveDrawingRevision(activeOrg.id, open.drawing.id, revId);
      setOpen(await getDrawing(activeOrg.id, open.drawing.id));
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs drawing:approve)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Drawing register</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="dp">Project</label>
        <select id="dp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {projectId && (
        <form onSubmit={create} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
          <div><label className="bc-label" htmlFor="dn">Number</label><input id="dn" className="bc-input" style={{ width: 120 }} value={num} onChange={(e) => setNum(e.target.value)} /></div>
          <div style={{ flex: 1 }}><label className="bc-label" htmlFor="dt">Title</label><input id="dt" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div><label className="bc-label" htmlFor="dd">Discipline</label>
            <select id="dd" className="bc-input" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              {['architectural', 'structural', 'mep', 'civil', 'other'].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          <button className="bc-btn" disabled={!num.trim() || !title.trim()}>Register</button>
        </form>
      )}

      <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 10 }}>
          {drawings.length === 0 ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No drawings.</p></div>
          ) : drawings.map((dr) => (
            <div key={dr.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }} onClick={() => openDrawing(dr.id)}>
              <div><div style={{ fontWeight: 700 }}>{dr.number} — {dr.title}</div><div className="bc-muted" style={{ fontSize: 12 }}>{dr.discipline}</div></div>
              <span className="bc-chip">{dr.status}</span>
            </div>
          ))}
        </div>

        {open && (
          <div className="bc-card">
            <h2 style={{ marginTop: 0 }}>{open.drawing.number} — {open.drawing.title}</h2>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input className="bc-input" placeholder="New revision (e.g. A, B, 1)" value={revLabel} onChange={(e) => setRevLabel(e.target.value)} />
              <button className="bc-btn" onClick={addRev} disabled={!revLabel.trim()}>Add revision</button>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {open.revisions.map((r) => (
                <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--bc-border)', paddingBottom: 6 }}>
                  <div>
                    Rev {r.revision}
                    {r.id === open.drawing.current_revision_id && <span className="bc-chip" style={{ marginLeft: 6 }}>current</span>}
                    {r.superseded && <span className="bc-chip" style={{ marginLeft: 6, background: 'rgba(192,57,43,0.12)', color: 'var(--bc-danger)' }}>superseded</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="bc-chip">{r.status}</span>
                    {r.status !== 'approved' && r.status !== 'superseded' && (
                      <button className="bc-btn" onClick={() => approve(r.id)}>Approve</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
