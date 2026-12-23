'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addDrawingRevision,
  approveDrawingRevision,
  createDrawing,
  getDrawing,
  getDrawingRegister,
  listDrawings,
  listProjects,
  type Drawing,
  type DrawingRegister,
  type DrawingRevision,
  type Project,
} from '@/lib/api';

export default function DrawingsPage() {
  const { activeOrg, permissions } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [register, setRegister] = useState<DrawingRegister | null>(null);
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
      const [rows, reg] = await Promise.all([
        listDrawings(activeOrg.id, projectId),
        getDrawingRegister(activeOrg.id, projectId).catch(() => null),
      ]);
      setDrawings(rows);
      setRegister(reg);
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
      await load();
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

      {register && register.totals.drawings > 0 && (
        <div className="bc-card" style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 10 }}>
            <strong>Drawing register</strong>
            <span className="bc-chip">{register.totals.drawings} sheets</span>
            <span className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{register.totals.approved} approved</span>
            {register.totals.withPending > 0 && <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff' }}>{register.totals.withPending} with pending revision</span>}
            <span className="bc-muted" style={{ fontSize: 13 }}>{register.totals.totalRevisions} revisions · {register.totals.superseded} superseded</span>
          </div>
          <div style={{ overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--bc-muted)' }}>
                  <th style={{ padding: '4px 8px' }}>Number</th><th style={{ padding: '4px 8px' }}>Title</th>
                  <th style={{ padding: '4px 8px' }}>Discipline</th><th style={{ padding: '4px 8px' }}>Current</th>
                  <th style={{ padding: '4px 8px' }}>Latest</th><th style={{ padding: '4px 8px' }}>Revs</th><th style={{ padding: '4px 8px' }}>Pending</th>
                </tr>
              </thead>
              <tbody>
                {register.drawings.map((d) => (
                  <tr key={d.drawingId} style={{ borderTop: '1px solid var(--bc-border, #eee)' }}>
                    <td style={{ padding: '4px 8px', fontWeight: 700 }}>{d.number}</td>
                    <td style={{ padding: '4px 8px', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</td>
                    <td style={{ padding: '4px 8px' }}>{d.discipline}</td>
                    <td style={{ padding: '4px 8px' }}>{d.currentRevision ?? <span className="bc-muted">—</span>}</td>
                    <td style={{ padding: '4px 8px' }}>{d.latestRevision ?? <span className="bc-muted">—</span>}</td>
                    <td style={{ padding: '4px 8px' }}>{d.revisionCount}</td>
                    <td style={{ padding: '4px 8px' }}>{d.pending ? <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff' }}>pending</span> : <span className="bc-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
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
            {open.drawing.current_revision_id && (!permissions || permissions.includes('estimate:read')) && (
              <p style={{ marginTop: 0 }}>This design is approved. <Link href={`/dashboard/building?project=${projectId}&drawing=${open.drawing.id}`}>Work out its cost and check the rules</Link></p>
            )}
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
