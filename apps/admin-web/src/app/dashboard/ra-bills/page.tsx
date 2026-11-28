'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createRaBill,
  getRaBill,
  listContracts,
  listProjects,
  listRaBills,
  raBillAction,
  type Contract,
  type Project,
  type RaBill,
  type RaBillDetail,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function RaBillsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [bills, setBills] = useState<RaBill[]>([]);
  const [selected, setSelected] = useState<RaBillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new bill
  const [contractId, setContractId] = useState('');
  const [desc, setDesc] = useState('');
  const [gross, setGross] = useState('');
  const [retPct, setRetPct] = useState('5');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [cs, bs] = await Promise.all([listContracts(activeOrg.id, projectId), listRaBills(activeOrg.id, projectId)]);
      const active = cs.filter((c) => c.status === 'active');
      setContracts(active);
      setContractId((v) => v || active[0]?.id || '');
      setBills(bs);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try { setSelected(await getRaBill(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open bill'); }
  }

  async function addBill(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !contractId || !desc.trim() || !(Number(gross) >= 0)) return;
    try {
      await createRaBill(activeOrg.id, contractId, { description: desc.trim(), grossAmount: Number(gross), retentionPct: Number(retPct) || 0 });
      setDesc(''); setGross('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs rabill:create; contract must be active)'); }
  }

  async function act(bill: RaBill, action: 'submit' | 'certify' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await raBillAction(activeOrg.id, bill.id, action, bill.version, body); await load(); if (selected?.bill.id === bill.id) await open(bill.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const contractNo = (id: string) => contracts.find((c) => c.id === id)?.number ?? id.slice(0, 8);

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>RA bills — progress billing</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="rp">Project</label>
        <select id="rp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <form onSubmit={addBill} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="rc">Contract (active)</label>
          <select id="rc" className="bc-input" value={contractId} onChange={(e) => setContractId(e.target.value)}>
            {contracts.length === 0 && <option value="">No active contracts</option>}
            {contracts.map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 160 }}><label className="bc-label" htmlFor="rd">Description</label><input id="rd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="rg">Gross ₹</label><input id="rg" className="bc-input" style={{ width: 120 }} value={gross} onChange={(e) => setGross(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="rr">Retention %</label><input id="rr" className="bc-input" style={{ width: 90 }} value={retPct} onChange={(e) => setRetPct(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={!contractId || !desc.trim() || !(Number(gross) >= 0)}>Prepare bill</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>RA bills</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {bills.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No bills.</p></div> : bills.map((b) => (
              <div key={b.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.bill.id === b.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(b.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{b.number}</strong> · {contractNo(b.contract_id)}<div className="bc-muted" style={{ fontSize: 13 }}>Gross {inr(b.gross_amount)} · net {inr(b.net_amount)}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <span className="bc-chip">{b.status}</span>
                    {b.status === 'draft' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); act(b, 'submit'); }}>Submit</button>}
                    {b.status === 'submitted' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); act(b, 'certify'); }}>Certify</button>}
                    {b.status === 'submitted' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); act(b, 'reject'); }}>Reject</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.bill.number} — detail` : 'Select a bill'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a bill to see its retention split and the contract valuation it bills against.</p></div>
          ) : (
            <>
              <div className="bc-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
                <div>Gross <strong>{inr(selected.bill.gross_amount)}</strong></div>
                <div>Retention ({Number(selected.bill.retention_pct)}%) <strong>{inr(selected.bill.retention_amount)}</strong></div>
                <div>Net <strong>{inr(selected.bill.net_amount)}</strong></div>
              </div>
              <div className="bc-card" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <div>Revised contract <strong>{inr(selected.contractRevisedValue)}</strong></div>
                <div>Certified to date <strong>{inr(selected.certifiedToDate)}</strong></div>
                <div>Remaining <strong>{inr(selected.remainingToCertify)}</strong></div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
