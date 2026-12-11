'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createMaterialRequest,
  createVendor,
  getProcurementAnalytics,
  listMaterialRequests,
  listProjects,
  listVendors,
  mrAction,
  revokeVendorPortal,
  shareVendorPortal,
  type MaterialRequest,
  type ProcurementAnalytics,
  type Project,
  type Vendor,
} from '@/lib/api';

function money(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function ProcurementPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [mrs, setMrs] = useState<MaterialRequest[]>([]);
  const [spend, setSpend] = useState<ProcurementAnalytics | null>(null);
  const [vendorName, setVendorName] = useState('');
  const [mrTitle, setMrTitle] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [vendorLink, setVendorLink] = useState<{ vendorId: string; url: string } | null>(null);

  async function shareVendor(v: Vendor) {
    if (!activeOrg) return;
    try {
      const { token } = await shareVendorPortal(activeOrg.id, v.id);
      setVendorLink({ vendorId: v.id, url: `${window.location.origin}/public/vendors/${token}` });
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs vendor:manage)'); }
  }
  async function revokeVendor(v: Vendor) {
    if (!activeOrg) return;
    try { await revokeVendorPortal(activeOrg.id, v.id); if (vendorLink?.vendorId === v.id) setVendorLink(null); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => {
      setProjects(p);
      setProjectId((cur) => cur || p[0]?.id || '');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [activeOrg]);

  const loadVendors = useCallback(async () => {
    if (!activeOrg) return;
    try { setVendors(await listVendors(activeOrg.id)); } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
  }, [activeOrg]);
  const loadMrs = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [list, an] = await Promise.all([
        listMaterialRequests(activeOrg.id, projectId),
        getProcurementAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setMrs(list);
      setSpend(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void loadVendors(); }, [loadVendors]);
  useEffect(() => { void loadMrs(); }, [loadMrs]);

  async function addVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !vendorName.trim()) return;
    try { await createVendor(activeOrg.id, { name: vendorName.trim() }); setVendorName(''); await loadVendors(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs vendor:manage)'); }
  }
  async function addMr(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || mrTitle.trim().length < 2 || !itemDesc.trim()) return;
    try {
      await createMaterialRequest(activeOrg.id, {
        projectId, title: mrTitle.trim(),
        items: [{ description: itemDesc.trim(), quantity: Number(itemQty) || 1, unit: 'nos' }],
      });
      setMrTitle(''); setItemDesc(''); setItemQty('1');
      await loadMrs();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create MR'); }
  }
  async function act(mr: MaterialRequest, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg) return;
    const body = action === 'reject' ? { rejectReason: window.prompt('Reason?') ?? '' } : undefined;
    try { await mrAction(activeOrg.id, mr.id, action, mr.version, body); await loadMrs(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); await loadMrs(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Procurement</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <div className="bc-label" style={{ marginBottom: 6 }}>Vendors</div>
        <form onSubmit={addVendor} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <input className="bc-input" placeholder="Vendor name" value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
          <button className="bc-btn" disabled={!vendorName.trim()}>Add</button>
        </form>
        {vendors.length === 0 ? <p className="bc-muted" style={{ margin: 0 }}>No vendors.</p> : (
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>{vendors.map((v) => (
            <li key={v.id}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>{v.name}</span> <span className="bc-chip">{v.status}</span>
                <button className="bc-btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => shareVendor(v)}>Portal link</button>
                {vendorLink?.vendorId === v.id && (
                  <button className="bc-btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => revokeVendor(v)}>Revoke</button>
                )}
              </div>
              {vendorLink?.vendorId === v.id && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <input className="bc-input" readOnly value={vendorLink.url} style={{ flex: 1, fontSize: 12 }} onFocus={(e) => e.target.select()} />
                  <button className="bc-btn" style={{ fontSize: 12 }} onClick={() => void navigator.clipboard?.writeText(vendorLink.url)}>Copy</button>
                </div>
              )}
            </li>
          ))}</ul>
        )}
      </div>

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="pp">Project</label>
        <select id="pp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {spend && spend.totalPos > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>PO spend — this project</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{money(spend.committedSpend)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Committed</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>issued + received</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: spend.outstandingValue > 0 ? '#8a6d1f' : undefined }}>{money(spend.outstandingValue)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Outstanding</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>issued, not received</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#1f7a4d' }}>{money(spend.receivedValue)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Received</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>goods in</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{money(spend.draftValue)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Draft pipeline</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>not yet committed</div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center', display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {(['draft', 'issued', 'received', 'cancelled'] as const).map((s) => (
                <span key={s} className="bc-chip">{s} {spend.byStatus[s]}</span>
              ))}
            </div>
          </div>
          {spend.byVendor.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="bc-muted" style={{ fontSize: 12, marginBottom: 6 }}>Committed by vendor</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {spend.byVendor.slice(0, 5).map((v, idx) => (
                  <div key={v.vendorId ?? `none-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, borderBottom: '1px solid var(--bc-border)', paddingBottom: 3 }}>
                    <span>{v.vendorName ?? '— no vendor —'} <span className="bc-muted">({v.poCount} PO{v.poCount === 1 ? '' : 's'})</span></span>
                    <strong>{money(v.committed)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {projectId && (
        <form onSubmit={addMr} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1 }}><label className="bc-label" htmlFor="mt">Material request title</label><input id="mt" className="bc-input" value={mrTitle} onChange={(e) => setMrTitle(e.target.value)} /></div>
          <div style={{ flex: 1 }}><label className="bc-label" htmlFor="id2">Item</label><input id="id2" className="bc-input" value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} /></div>
          <div><label className="bc-label" htmlFor="iq">Qty</label><input id="iq" className="bc-input" style={{ width: 80 }} value={itemQty} onChange={(e) => setItemQty(e.target.value)} /></div>
          <button className="bc-btn" disabled={mrTitle.trim().length < 2 || !itemDesc.trim()}>Create MR</button>
        </form>
      )}

      <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
        {mrs.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No material requests.</p></div> : mrs.map((mr) => (
          <div key={mr.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div><strong>{mr.number}</strong> — {mr.title}{mr.reject_reason ? <span className="bc-muted"> · {mr.reject_reason}</span> : ''}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="bc-chip">{mr.status}</span>
              {mr.status === 'draft' && <button className="bc-btn" onClick={() => act(mr, 'submit')}>Submit</button>}
              {mr.status === 'submitted' && <button className="bc-btn" onClick={() => act(mr, 'approve')}>Approve</button>}
              {mr.status === 'submitted' && <button className="bc-btn" style={{ background: 'var(--bc-danger)' }} onClick={() => act(mr, 'reject')}>Reject</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
