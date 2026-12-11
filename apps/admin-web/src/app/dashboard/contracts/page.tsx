'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  changeOrderAction,
  contractAction,
  createChangeOrder,
  createContract,
  getContract,
  getContractAnalytics,
  listContracts,
  listProjects,
  type Contract,
  type ContractAnalytics,
  type ContractDetail,
  type Project,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function ContractsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [position, setPosition] = useState<ContractAnalytics | null>(null);
  const [selected, setSelected] = useState<ContractDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new contract
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [value, setValue] = useState('');
  const [kind, setKind] = useState('client');
  // new change order
  const [coDesc, setCoDesc] = useState('');
  const [coAmt, setCoAmt] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [list, pos] = await Promise.all([
        listContracts(activeOrg.id, projectId),
        getContractAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setContracts(list);
      setPosition(pos);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try { setSelected(await getContract(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open contract'); }
  }

  async function addContract(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim() || !counterparty.trim()) return;
    try {
      await createContract(activeOrg.id, { projectId, title: title.trim(), counterparty: counterparty.trim(), kind, originalValue: Number(value) || 0 });
      setTitle(''); setCounterparty(''); setValue('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs contract:create + project membership)'); }
  }

  async function conAct(c: Contract, action: 'activate' | 'close' | 'cancel') {
    if (!activeOrg) return;
    try { await contractAction(activeOrg.id, c.id, action, c.version); await load(); if (selected?.contract.id === c.id) await open(c.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  async function addCO(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !coDesc.trim() || coAmt.trim() === '') return;
    try {
      await createChangeOrder(activeOrg.id, selected.contract.id, { description: coDesc.trim(), amount: Number(coAmt) });
      setCoDesc(''); setCoAmt('');
      await open(selected.contract.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs contract:create; contract must be active)'); }
  }

  async function coAct(coId: string, version: number, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg || !selected) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await changeOrderAction(activeOrg.id, coId, action, version, body); await open(selected.contract.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await open(selected.contract.id); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Contracts &amp; change orders</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="cp">Project</label>
        <select id="cp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {position && position.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Contract position — this project</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#1f7a4d' }}>{inr(position.client.revised)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Client (revenue)</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>
                {position.client.count} contract{position.client.count === 1 ? '' : 's'}
                {position.client.changeOrders !== 0 ? ` · ${inr(position.client.changeOrders)} COs` : ''}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#b23b3b' }}>{inr(position.subcontract.revised)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Subcontract (cost)</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>
                {position.subcontract.count} contract{position.subcontract.count === 1 ? '' : 's'}
                {position.subcontract.changeOrders !== 0 ? ` · ${inr(position.subcontract.changeOrders)} COs` : ''}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: position.netPosition >= 0 ? undefined : '#b23b3b' }}>{inr(position.netPosition)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Net position</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>revenue − committed cost</div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center', display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {(['draft', 'active', 'closed', 'cancelled'] as const).map((s) => (
                <span key={s} className="bc-chip">{s} {position.byStatus[s]}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      <form onSubmit={addContract} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 160 }}><label className="bc-label" htmlFor="ct">Title</label><input id="ct" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ flex: 1, minWidth: 140 }}><label className="bc-label" htmlFor="cc2">Counterparty</label><input id="cc2" className="bc-input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="ck">Kind</label>
          <select id="ck" className="bc-input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="client">client</option>
            <option value="subcontract">subcontract</option>
          </select>
        </div>
        <div><label className="bc-label" htmlFor="cv">Value ₹</label><input id="cv" className="bc-input" style={{ width: 120 }} value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={!title.trim() || !counterparty.trim()}>Create contract</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Contracts</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {contracts.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No contracts.</p></div> : contracts.map((c) => (
              <div key={c.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.contract.id === c.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(c.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{c.number}</strong> · {c.title}<div className="bc-muted" style={{ fontSize: 13 }}>{c.counterparty} · {c.kind} · {inr(c.original_value)}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <span className="bc-chip">{c.status}</span>
                    {c.status === 'draft' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); conAct(c, 'activate'); }}>Activate</button>}
                    {c.status === 'active' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); conAct(c, 'close'); }}>Close</button>}
                    {(c.status === 'draft' || c.status === 'active') && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); conAct(c, 'cancel'); }}>Cancel</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.contract.number} — change orders` : 'Select a contract'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a contract to view its valuation and change orders.</p></div>
          ) : (
            <>
              <div className="bc-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
                <div>Original <strong>{inr(selected.originalValue)}</strong></div>
                <div>Adjustments <strong>{Number(selected.approvedAdjustments) < 0 ? '−' : ''}{inr(Math.abs(Number(selected.approvedAdjustments)))}</strong></div>
                <div>Revised <strong>{inr(selected.revisedValue)}</strong></div>
              </div>

              {selected.contract.status === 'active' ? (
                <form onSubmit={addCO} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                  <div style={{ flex: 1, minWidth: 160 }}><label className="bc-label" htmlFor="cod">Description</label><input id="cod" className="bc-input" value={coDesc} onChange={(e) => setCoDesc(e.target.value)} /></div>
                  <div><label className="bc-label" htmlFor="coa">Amount ₹ (±)</label><input id="coa" className="bc-input" style={{ width: 120 }} value={coAmt} onChange={(e) => setCoAmt(e.target.value)} inputMode="decimal" /></div>
                  <button className="bc-btn" disabled={!coDesc.trim() || coAmt.trim() === ''}>Raise change order</button>
                </form>
              ) : (
                <p className="bc-muted">Change orders can be raised once the contract is active.</p>
              )}

              <div style={{ display: 'grid', gap: 10 }}>
                {selected.changeOrders.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No change orders.</p></div> : selected.changeOrders.map((co) => {
                  const neg = Number(co.amount) < 0;
                  return (
                    <div key={co.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ minWidth: 0 }}><strong>{co.number}</strong> · {co.description}<div className="bc-muted" style={{ fontSize: 13 }}>{neg ? '−' : '+'}{inr(Math.abs(Number(co.amount)))}</div></div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                        <span className="bc-chip">{co.status}</span>
                        {co.status === 'draft' && <button className="bc-btn" onClick={() => coAct(co.id, co.version, 'submit')}>Submit</button>}
                        {co.status === 'submitted' && <button className="bc-btn" onClick={() => coAct(co.id, co.version, 'approve')}>Approve</button>}
                        {co.status === 'submitted' && <button className="bc-btn" onClick={() => coAct(co.id, co.version, 'reject')}>Reject</button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
