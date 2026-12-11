'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addEstimateItem,
  createEstimate,
  estimateAction,
  getEstimate,
  getEstimateAnalytics,
  listEstimates,
  listProjects,
  removeEstimateItem,
  type Estimate,
  type EstimateAnalytics,
  type EstimateDetail,
  type Project,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function EstimatesPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [analytics, setAnalytics] = useState<EstimateAnalytics | null>(null);
  const [selected, setSelected] = useState<EstimateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  // new item
  const [desc, setDesc] = useState('');
  const [unit, setUnit] = useState('nos');
  const [qty, setQty] = useState('1');
  const [rate, setRate] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [es, an] = await Promise.all([
        listEstimates(activeOrg.id, projectId),
        getEstimateAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setEstimates(es);
      setAnalytics(an);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try { setSelected(await getEstimate(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open estimate'); }
  }

  async function addEstimate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    try {
      const d = await createEstimate(activeOrg.id, { projectId, title: title.trim() });
      setTitle('');
      await load();
      await open(d.estimate.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs estimate:create + project membership)'); }
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !desc.trim() || !(Number(rate) >= 0)) return;
    try {
      await addEstimateItem(activeOrg.id, selected.estimate.id, { description: desc.trim(), unit, quantity: Number(qty) || 0, rate: Number(rate) });
      setDesc(''); setQty('1'); setRate('');
      await open(selected.estimate.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (draft only)'); }
  }

  async function removeItem(itemId: string) {
    if (!activeOrg || !selected) return;
    try { await removeEstimateItem(activeOrg.id, itemId); await open(selected.estimate.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }

  async function act(est: Estimate, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await estimateAction(activeOrg.id, est.id, action, est.version, body); await load(); if (selected?.estimate.id === est.id) await open(est.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const isDraft = selected?.estimate.status === 'draft';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Estimates / BOQ</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="ep">Project</label>
        <select id="ep" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Budget — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} estimate{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Approved baseline</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{inr(analytics.approvedValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Awaiting approval</div><strong style={{ fontSize: 18, color: analytics.submittedValue > 0 ? '#8a6d1f' : undefined }}>{inr(analytics.submittedValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>In draft</div><strong style={{ fontSize: 18 }}>{inr(analytics.draftValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.approved} approved · {analytics.byStatus.submitted} submitted · {analytics.byStatus.draft} draft · {analytics.byStatus.rejected} rejected</div></div>
          </div>
        </div>
      )}

      <form onSubmit={addEstimate} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 200 }}><label className="bc-label" htmlFor="et">New estimate title</label><input id="et" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Civil BOQ — Block A" /></div>
        <button className="bc-btn" disabled={!title.trim()}>Create estimate</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Estimates</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {estimates.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No estimates.</p></div> : estimates.map((e) => (
              <div key={e.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.estimate.id === e.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(e.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{e.number}</strong> · {e.title}<div className="bc-muted" style={{ fontSize: 13 }}>{inr(e.total ?? 0)}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <span className="bc-chip">{e.status}</span>
                    {e.status === 'draft' && <button className="bc-btn" onClick={(ev) => { ev.stopPropagation(); act(e, 'submit'); }}>Submit</button>}
                    {e.status === 'submitted' && <button className="bc-btn" onClick={(ev) => { ev.stopPropagation(); act(e, 'approve'); }}>Approve</button>}
                    {e.status === 'submitted' && <button className="bc-btn" onClick={(ev) => { ev.stopPropagation(); act(e, 'reject'); }}>Reject</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.estimate.number} — items (total ${inr(selected.total)})` : 'Select an estimate'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick an estimate to view its bill of quantities.</p></div>
          ) : (
            <>
              {isDraft && (
                <form onSubmit={addItem} className="bc-card" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                  <div style={{ flex: 1, minWidth: 140 }}><label className="bc-label" htmlFor="id">Item</label><input id="id" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
                  <div><label className="bc-label" htmlFor="iu">Unit</label><input id="iu" className="bc-input" style={{ width: 70 }} value={unit} onChange={(e) => setUnit(e.target.value)} /></div>
                  <div><label className="bc-label" htmlFor="iq">Qty</label><input id="iq" className="bc-input" style={{ width: 70 }} value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" /></div>
                  <div><label className="bc-label" htmlFor="ir">Rate ₹</label><input id="ir" className="bc-input" style={{ width: 90 }} value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></div>
                  <button className="bc-btn" disabled={!desc.trim() || !(Number(rate) >= 0)}>Add</button>
                </form>
              )}
              <div className="bc-card" style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left' }}>
                      <th style={{ padding: '4px 6px' }}>Description</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right' }}>Qty</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right' }}>Rate</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right' }}>Amount</th>
                      {isDraft && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.length === 0 ? (
                      <tr><td colSpan={isDraft ? 5 : 4} className="bc-muted" style={{ padding: 6 }}>No items.</td></tr>
                    ) : selected.items.map((it) => (
                      <tr key={it.id} style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                        <td style={{ padding: '4px 6px' }}>{it.description} <span className="bc-muted">({it.unit})</span></td>
                        <td style={{ padding: '4px 6px', textAlign: 'right' }}>{Number(it.quantity)}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right' }}>{inr(it.rate)}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right' }}>{inr(it.amount)}</td>
                        {isDraft && <td style={{ padding: '4px 6px', textAlign: 'right' }}><button className="bc-btn" onClick={() => removeItem(it.id)}>✕</button></td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: '2px solid rgba(0,0,0,0.15)', fontWeight: 600 }}>
                      <td style={{ padding: '4px 6px' }} colSpan={3}>Total</td>
                      <td style={{ padding: '4px 6px', textAlign: 'right' }}>{inr(selected.total)}</td>
                      {isDraft && <td />}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
