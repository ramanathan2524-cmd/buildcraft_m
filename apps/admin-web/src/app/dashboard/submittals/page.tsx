'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addSubmittalRevision,
  createSubmittal,
  getSubmittal,
  listProjects,
  listSubmittals,
  listSubmittalReviewDue,
  reviewSubmittalRevision,
  submitSubmittalRevision,
  type Project,
  type Submittal,
  type SubmittalDetail,
  type SubmittalRevision,
  type SubmittalWorklistItem,
} from '@/lib/api';

const TYPE_LABEL: Record<string, string> = {
  shop_drawing: 'Shop drawing', product_data: 'Product data', samples: 'Samples', mockup: 'Mock-up', other: 'Other',
};
const DISPO_LABEL: Record<string, string> = {
  approved: 'Approved', approved_as_noted: 'Approved as noted', revise_and_resubmit: 'Revise & resubmit', rejected: 'Rejected',
};

export default function SubmittalsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [submittals, setSubmittals] = useState<Submittal[]>([]);
  const [worklist, setWorklist] = useState<SubmittalWorklistItem[]>([]);
  const [selected, setSelected] = useState<SubmittalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new submittal
  const [title, setTitle] = useState('');
  const [specSection, setSpecSection] = useState('');
  const [type, setType] = useState<'shop_drawing' | 'product_data' | 'samples' | 'mockup' | 'other'>('shop_drawing');
  const [requiredBy, setRequiredBy] = useState('');
  const [revNotes, setRevNotes] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [rows, due] = await Promise.all([
        listSubmittals(activeOrg.id, projectId),
        listSubmittalReviewDue(activeOrg.id, { projectId }).catch(() => []),
      ]);
      setSubmittals(rows);
      setWorklist(due);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  const open = useCallback(async (id: string) => {
    if (!activeOrg) return;
    try { setSelected(await getSubmittal(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open'); }
  }, [activeOrg]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    try {
      await createSubmittal(activeOrg.id, { projectId, title: title.trim(), specSection: specSection.trim() || undefined, submittalType: type, requiredBy: requiredBy || undefined });
      setTitle(''); setSpecSection(''); setRequiredBy('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs submittal:create + project membership)'); }
  }

  async function addRev() {
    if (!activeOrg || !selected) return;
    try { await addSubmittalRevision(activeOrg.id, selected.submittal.id, { notes: revNotes.trim() || undefined }); setRevNotes(''); await open(selected.submittal.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to add revision'); }
  }

  async function submitRev(r: SubmittalRevision) {
    if (!activeOrg || !selected) return;
    try { await submitSubmittalRevision(activeOrg.id, r.id, r.version); await open(selected.submittal.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to submit'); await open(selected.submittal.id); }
  }

  async function review(r: SubmittalRevision, disposition: 'approved' | 'approved_as_noted' | 'revise_and_resubmit' | 'rejected') {
    if (!activeOrg || !selected) return;
    const reviewNotes = window.prompt(`Review notes for “${DISPO_LABEL[disposition]}”? (optional)`) ?? undefined;
    try { await reviewSubmittalRevision(activeOrg.id, r.id, r.version, { disposition, reviewNotes: reviewNotes || undefined }); await open(selected.submittal.id); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to review (needs submittal:review; reviewer ≠ submitter)'); await open(selected.submittal.id); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Submittals — shop drawings, product data & samples</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="sp">Project</label>
        <select id="sp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {worklist.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
            <div style={{ fontWeight: 700 }}>Review due</div>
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
                <span className="bc-muted" style={{ fontSize: 12 }}>{i.requiredBy}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={add} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 180 }}><label className="bc-label" htmlFor="st">Title</label><input id="st" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Rebar shop drawings" /></div>
        <div><label className="bc-label" htmlFor="ss">Spec section</label><input id="ss" className="bc-input" style={{ width: 120 }} value={specSection} onChange={(e) => setSpecSection(e.target.value)} placeholder="03 30 00" /></div>
        <div><label className="bc-label" htmlFor="sty">Type</label>
          <select id="sty" className="bc-input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="srb">Required by</label><input id="srb" type="date" className="bc-input" value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
        <button className="bc-btn" disabled={!title.trim()}>Create submittal</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Submittal log</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {submittals.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No submittals.</p></div> : submittals.map((s) => (
              <div key={s.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.submittal.id === s.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(s.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{s.number}</strong> · {s.title}<div className="bc-muted" style={{ fontSize: 13 }}>{TYPE_LABEL[s.submittal_type]}{s.spec_section ? ` · ${s.spec_section}` : ''}{s.required_by ? ` · needed ${s.required_by}` : ''}</div></div>
                  <span className="bc-chip">{s.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.submittal.number} — revisions` : 'Select a submittal'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a submittal to add a revision, submit it for review, and record a disposition.</p></div>
          ) : (
            <>
              {selected.submittal.status === 'open' && (
                <div className="bc-card" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                  <div style={{ flex: 1, minWidth: 140 }}><label className="bc-label" htmlFor="rn">Transmittal notes</label><input id="rn" className="bc-input" value={revNotes} onChange={(e) => setRevNotes(e.target.value)} placeholder="Issue for review" /></div>
                  <button className="bc-btn" onClick={addRev}>Add revision</button>
                </div>
              )}
              <div style={{ display: 'grid', gap: 10 }}>
                {selected.revisions.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No revisions yet — add one.</p></div> : selected.revisions.map((r) => (
                  <div key={r.id} className="bc-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div><strong>Rev {r.revision}</strong> <span className="bc-chip">{r.status}</span>{r.disposition && <span className="bc-chip" style={{ marginLeft: 6 }}>{DISPO_LABEL[r.disposition]}</span>}</div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {r.status === 'draft' && <button className="bc-btn" onClick={() => submitRev(r)}>Submit for review</button>}
                        {r.status === 'submitted' && <>
                          <button className="bc-btn" onClick={() => review(r, 'approved')}>Approve</button>
                          <button className="bc-btn" onClick={() => review(r, 'approved_as_noted')}>As noted</button>
                          <button className="bc-btn" onClick={() => review(r, 'revise_and_resubmit')}>Revise</button>
                          <button className="bc-btn" onClick={() => review(r, 'rejected')}>Reject</button>
                        </>}
                      </div>
                    </div>
                    {r.notes && <div className="bc-muted" style={{ fontSize: 13, marginTop: 6 }}>{r.notes}</div>}
                    {r.review_notes && <div style={{ fontSize: 13, marginTop: 6 }}><strong>Review:</strong> {r.review_notes}</div>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
