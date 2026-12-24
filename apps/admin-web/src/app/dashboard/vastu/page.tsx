'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkVastu, deleteVastu, getVastuGuide, listDrawings, listVastu, saveVastu,
  type Direction, type Drawing, type VastuFinding, type VastuInput, type VastuReview, type VastuRule,
} from '@/lib/api';
import { useOrg } from '../OrgProvider';
import { problem, useProjects } from '../studio';
import { openDrawing } from './detect';
import '../studio.css';
import './vastu.css';

const NAMES: Record<string, string> = { N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west', C: 'Centre' };
const RING: Direction[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Page cells in reading order, as steps clockwise from the top. */
const CELLS = [7, 0, 1, 6, null, 2, 5, 4, 3];
const VERDICT = { good: ['Good', 'good'], ok: ['Acceptable', 'ok'], avoid: ['Usually avoided', 'bad'] } as const;
const blank = (): VastuInput => ({ name: 'Ground floor', drawingId: null, topDirection: null, frame: { x: 0, y: 0, w: 1, h: 1 }, rooms: [], questions: [] });
type Mode = 'rooms' | 'outline';

export default function VastuPage() {
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const canEdit = !permissions || permissions.includes('drawing:create');
  const [error, setError] = useState<string | null>(null);
  const { projects, projectId, setProjectId } = useProjects(orgId, setError);
  const [guide, setGuide] = useState<VastuRule[]>([]);
  const [reviews, setReviews] = useState<VastuReview[]>([]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [was, setWas] = useState<{ id: string; version: number } | null>(null);
  const [v, setV] = useState<VastuInput>(blank);
  const [findings, setFindings] = useState<VastuFinding[] | null>(null);
  const [tab, setTab] = useState<'check' | 'questions' | 'guide'>('check');
  const [picture, setPicture] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<Mode>('rooms');
  const [kind, setKind] = useState('kitchen');
  const corner = useRef<{ x: number; y: number } | null>(null);
  const [first, setFirst] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => { if (orgId) getVastuGuide(orgId).then(setGuide).catch((e) => setError(problem(e))); }, [orgId]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);

  const show = useCallback((r: VastuReview | null) => {
    setWas(r && { id: r.id, version: r.version });
    setV(r ? { name: r.name, drawingId: r.drawing_id, topDirection: r.top_direction, frame: r.frame, rooms: r.rooms, questions: r.questions } : blank());
    setDirty(false);
  }, []);

  useEffect(() => {
    if (!orgId || !projectId) return;
    let live = true;
    setReviews([]);
    setDrawings([]);
    setPicture(null);
    setNotice(null);
    listVastu(orgId, projectId).then((r) => { if (live) { setReviews(r); show(r[0] ?? null); } }).catch((e) => live && setError(problem(e)));
    listDrawings(orgId, projectId).then((d) => live && setDrawings(d)).catch(() => undefined);
    return () => { live = false; };
  }, [orgId, projectId, show]);

  useEffect(() => {
    if (!orgId || !v.topDirection || !v.rooms.length) { setFindings(null); return; }
    let live = true;
    const wait = setTimeout(() => {
      checkVastu(orgId, { topDirection: v.topDirection, frame: v.frame, rooms: v.rooms }).then((f) => live && setFindings(f)).catch((e) => live && setError(problem(e)));
    }, 150);
    return () => { live = false; clearTimeout(wait); };
  }, [orgId, v.topDirection, v.frame, v.rooms]);

  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;

  const change = (patch: Partial<VastuInput>) => { setV((old) => ({ ...old, ...patch })); setDirty(true); setNotice(null); };
  const leave = () => !dirty || window.confirm('Leave without saving this review?');
  const label = (key: string) => guide.find((g) => g.key === key)?.label ?? key;
  const found = findings?.length === v.rooms.length ? findings : null;
  const count = (verdict: string) => found?.filter((f) => f.verdict === verdict).length ?? 0;

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const d = await openDrawing(file);
      setPicture(d.url);
      const replace = d.rooms.length > 0 && (!v.rooms.length || window.confirm(`Replace the marked rooms with the ${d.rooms.length} found in this drawing?`));
      if (replace) change({ rooms: d.rooms });
      setNotice(d.rooms.length ? `${d.rooms.length} room names found. Check that each one is right.`
        : d.readable ? 'No room names found in this PDF. Choose a room, then click it on the drawing.' : 'Choose a room, then click it on the drawing.');
    } catch (e) { setError(problem(e, 'Could not open this drawing.')); } finally { setBusy(false); }
  };

  const click = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canEdit) return;
    const box = e.currentTarget.getBoundingClientRect();
    const p = { x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) };
    if (mode === 'rooms') { change({ rooms: [...v.rooms, { kind, ...p }].slice(0, 80) }); return; }
    const a = corner.current;
    if (!a) { corner.current = p; setFirst(p); return; }
    corner.current = null;
    setFirst(null);
    const frame = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(a.x - p.x), h: Math.abs(a.y - p.y) };
    if (frame.w < 0.05 || frame.h < 0.05) { setError('That outline is too small. Click two opposite corners of the building.'); return; }
    setError(null);
    change({ frame });
    setMode('rooms');
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await saveVastu(orgId, projectId, v, was ?? undefined);
      setReviews(r.reviews);
      show(r.reviews.find((x) => x.id === r.id) ?? null);
      setNotice('Saved. The drawing itself stays on your computer.');
    } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  };

  const zones = CELLS.map((step) => (step === null ? 'C' : v.topDirection ? RING[(RING.indexOf(v.topDirection) + step) % 8] : null));

  return (
    <section className="st vastu">
      <div className="st-head">
        <div><h1>Vastu review</h1><p>Traditional direction checks for a floor plan.</p></div>
        <label className="st-noprint"><span className="bc-label">Project</span>
          <select className="bc-input" value={projectId} onChange={(e) => { if (leave()) setProjectId(e.target.value); }}>{projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {projects?.length === 0 && <p className="bc-muted">Create a project first.</p>}
      {projectId && (
        <>
          <div className="st-row" style={{ marginBottom: 16 }}>
            <label><span className="bc-label">Review</span>
              <select className="bc-input" value={was?.id ?? ''} onChange={(e) => { if (leave()) { show(reviews.find((r) => r.id === e.target.value) ?? null); setPicture(null); setNotice(null); } }}>
                {reviews.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}<option value="">New review</option>
              </select></label>
            <label><span className="bc-label">Floor or unit</span><input className="bc-input" maxLength={120} disabled={!canEdit} value={v.name} onChange={(e) => change({ name: e.target.value })} /></label>
            <label><span className="bc-label">Drawing in the register</span>
              <select className="bc-input" disabled={!canEdit} value={v.drawingId ?? ''} onChange={(e) => change({ drawingId: e.target.value || null })}>
                <option value="">Not linked</option>{drawings.map((d) => <option key={d.id} value={d.id}>{d.number} {d.title}</option>)}
              </select></label>
            <div className="st-row st-noprint">
              {canEdit && <button className="bc-btn" disabled={busy || !v.name.trim() || (!!was && !dirty)} onClick={() => void save()}>Save review</button>}
              <button className="bc-btn st-plain" disabled={!found} onClick={() => window.print()}>Print</button>
            </div>
          </div>
          {notice && <p role="status">{notice}</p>}
          <div className="st-tabs st-noprint" role="tablist" aria-label="Vastu review">
            {([['check', 'Drawing check'], ['questions', `Doubts and decisions${v.questions.length ? ` (${v.questions.length})` : ''}`], ['guide', 'Direction guide']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === 'check' && (
            <div className="st-split">
              <div>
                {canEdit && (
                  <div className="st-row st-noprint" style={{ marginBottom: 12 }}>
                    <label className="bc-btn vastu-file">{busy ? 'Opening…' : picture ? 'Change drawing' : 'Open a PDF or picture'}
                      <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
                    <label><span className="bc-label">Click to mark</span>
                      <select className="bc-input" value={mode === 'outline' ? 'outline' : kind} onChange={(e) => {
                        corner.current = null;
                        setFirst(null);
                        if (e.target.value === 'outline') setMode('outline'); else { setMode('rooms'); setKind(e.target.value); }
                      }}>
                        <optgroup label="A room">{guide.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</optgroup>
                        <option value="outline">The building outline (two corners)</option>
                      </select></label>
                  </div>
                )}
                <div className={`vastu-sheet${picture ? '' : ' empty'}`} onClick={click}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local file, never a remote image */}
                  {picture && <img src={picture} alt="Your drawing" draggable={false} />}
                  <div className="vastu-grid" style={{ left: `${v.frame.x * 100}%`, top: `${v.frame.y * 100}%`, width: `${v.frame.w * 100}%`, height: `${v.frame.h * 100}%` }} aria-hidden>
                    {zones.map((z, k) => <span key={k}>{z ?? ''}</span>)}
                  </div>
                  {first && <i className="vastu-corner" style={{ left: `${first.x * 100}%`, top: `${first.y * 100}%` }} />}
                  {v.rooms.map((r, k) => (
                    <span key={k} className={`vastu-pin ${found ? VERDICT[found[k].verdict][1] : ''}`} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%` }}>{label(r.kind)}</span>
                  ))}
                </div>
                <p className="st-soft">{mode === 'outline' ? (first ? 'Now click the opposite corner of the building.' : 'Click one corner of the building.')
                  : 'The grid should cover the building only, not the paper margins. If it does not, mark the building outline.'}</p>
              </div>
              <div className="st-stack">
                <label><span className="bc-label">Which direction is at the top of the drawing?</span>
                  <select className="bc-input" disabled={!canEdit} value={v.topDirection ?? ''} onChange={(e) => change({ topDirection: (e.target.value || null) as Direction | null })}>
                    <option value="">Choose from the north arrow</option>{RING.map((d) => <option key={d} value={d}>{NAMES[d]}</option>)}
                  </select></label>
                <div>
                  <h2>{found ? [count('good') && `${count('good')} good`, count('ok') && `${count('ok')} acceptable`, count('avoid') && `${count('avoid')} to think about`].filter(Boolean).join(', ') : 'Rooms'}</h2>
                  {!v.rooms.length && <p className="st-soft">No rooms marked yet.</p>}
                  {v.rooms.length > 0 && !v.topDirection && <p className="st-soft">Choose the direction above to see the results.</p>}
                  <ul className="st-list">
                    {v.rooms.map((r, k) => (
                      <li key={k}>
                        <div className="st-line">
                          {canEdit ? <select className="bc-input" aria-label={`Room ${k + 1}`} value={r.kind} onChange={(e) => change({ rooms: v.rooms.map((x, j) => (j === k ? { ...x, kind: e.target.value } : x)) })}>{guide.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select> : <strong>{label(r.kind)}</strong>}
                          <span className="st-line" style={{ alignItems: 'center', gap: 4 }}>
                            {found && <span className={`st-tag ${VERDICT[found[k].verdict][1]}`}>{VERDICT[found[k].verdict][0]}</span>}
                            {canEdit && <button className="st-x st-noprint" aria-label={`Remove ${label(r.kind)}`} onClick={() => change({ rooms: v.rooms.filter((_, j) => j !== k) })}>×</button>}
                          </span>
                        </div>
                        <small>{r.label && `“${r.label}”. `}{found?.[k].text}</small>
                      </li>
                    ))}
                  </ul>
                </div>
                {was && canEdit && <button className="bc-btn st-danger st-noprint" disabled={busy} onClick={async () => {
                  if (!window.confirm(`Delete the review "${v.name}"? This cannot be undone.`)) return;
                  setBusy(true);
                  try { const r = await deleteVastu(orgId, was.id); setReviews(r); show(r[0] ?? null); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
                }}>Delete review</button>}
              </div>
            </div>
          )}

          {tab === 'questions' && (
            <div className="st-stack">
              {!v.questions.length && <p className="st-soft">Write down what the client or the architect is unsure about, and what was decided.</p>}
              {v.questions.map((q, k) => {
                const set = (patch: Partial<typeof q>) => change({ questions: v.questions.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                return (
                  <div key={k} className="bc-card st-fields">
                    <label className="st-wide"><span className="bc-label">Doubt</span><input className="bc-input" disabled={!canEdit} maxLength={500} value={q.text} onChange={(e) => set({ text: e.target.value })} /></label>
                    <label><span className="bc-label">Answer</span><input className="bc-input" disabled={!canEdit} maxLength={1000} value={q.answer ?? ''} onChange={(e) => set({ answer: e.target.value })} /></label>
                    <label><span className="bc-label">Decision</span><select className="bc-input" disabled={!canEdit} value={q.decision} onChange={(e) => set({ decision: e.target.value as typeof q.decision })}><option value="open">Not decided</option><option value="keep">Keep the design</option><option value="change">Change the design</option></select></label>
                    {canEdit && <div className="st-row"><button className="bc-btn st-danger" onClick={() => change({ questions: v.questions.filter((_, j) => j !== k) })}>Remove</button></div>}
                  </div>
                );
              })}
              {canEdit && (
                <form className="st-row" onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  const text = String(new FormData(f).get('text')).trim();
                  if (text) { change({ questions: [...v.questions, { text, decision: 'open' as const }].slice(0, 50) }); f.reset(); }
                }}>
                  <label><span className="bc-label">New doubt</span><input className="bc-input" name="text" maxLength={500} placeholder="Can the toilet move to the north-west?" /></label>
                  <button className="bc-btn st-plain">Add</button>
                </form>
              )}
              {dirty && canEdit && <p className="st-soft">Press Save review to keep these.</p>}
            </div>
          )}

          {tab === 'guide' && (
            <div className="bc-card st-scroll">
              <table className="st-table">
                <thead><tr><th>Room</th><th>Best</th><th>Acceptable</th><th>Reason given</th></tr></thead>
                <tbody>{guide.map((g) => <tr key={g.key}><td><strong>{g.label}</strong></td><td>{g.best.map((d) => NAMES[d]).join(', ')}</td><td>{g.ok.map((d) => NAMES[d]).join(', ')}</td><td>{g.why}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <p className="st-soft" style={{ maxWidth: '75ch' }}>Vastu is a traditional preference, and guides differ. It never replaces the structural, fire and building rules.</p>
        </>
      )}
    </section>
  );
}
