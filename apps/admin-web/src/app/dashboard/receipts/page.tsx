'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createReceipt,
  getBillSettlement,
  listProjects,
  listRaBills,
  listReceipts,
  receiptAction,
  type Project,
  type RaBill,
  type Receipt,
  type Settlement,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function ReceiptsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [bills, setBills] = useState<RaBill[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [billId, setBillId] = useState('');
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new receipt
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('bank');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [bs, rs] = await Promise.all([listRaBills(activeOrg.id, projectId), listReceipts(activeOrg.id, projectId)]);
      const certified = bs.filter((b) => b.status === 'certified');
      setBills(certified);
      setBillId((v) => v || certified[0]?.id || '');
      setReceipts(rs);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  const loadSettlement = useCallback(async () => {
    if (!activeOrg || !billId) { setSettlement(null); return; }
    try { setSettlement(await getBillSettlement(activeOrg.id, billId)); }
    catch { setSettlement(null); }
  }, [activeOrg, billId]);

  useEffect(() => { void loadSettlement(); }, [loadSettlement]);

  async function addReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !billId || !(Number(amount) > 0)) return;
    try {
      await createReceipt(activeOrg.id, billId, { amount: Number(amount), method });
      setAmount('');
      await load(); await loadSettlement();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs receipt:create + project membership)'); }
  }

  async function act(r: Receipt, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const reason = window.prompt('Reason for rejection?'); if (reason === null) return; body = { rejectReason: reason }; }
    try { await receiptAction(activeOrg.id, r.id, action, r.version, body); await load(); await loadSettlement(); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const billNo = (id: string) => bills.find((b) => b.id === id)?.number ?? id.slice(0, 8);

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Client receipts</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="rp">Project</label>
        <select id="rp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <form onSubmit={addReceipt} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="rb">Certified bill</label>
          <select id="rb" className="bc-input" value={billId} onChange={(e) => setBillId(e.target.value)}>
            {bills.length === 0 && <option value="">No certified bills</option>}
            {bills.map((b) => <option key={b.id} value={b.id}>{b.number} (net {inr(b.net_amount)})</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="ra">Amount ₹</label><input id="ra" className="bc-input" style={{ width: 120 }} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="rm">Method</label>
          <select id="rm" className="bc-input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {['bank', 'cash', 'cheque', 'upi', 'card'].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <button className="bc-btn" disabled={!billId || !(Number(amount) > 0)}>Record receipt</button>
      </form>

      {settlement && billId && (
        <div className="bc-card" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between' }}>
          <div>{billNo(billId)} net <strong>{inr(settlement.netAmount)}</strong></div>
          <div>Received <strong>{inr(settlement.received)}</strong></div>
          <div>Outstanding <strong>{inr(settlement.outstanding)}</strong></div>
        </div>
      )}

      <h2 style={{ fontSize: 16 }}>Receipts</h2>
      <div style={{ display: 'grid', gap: 10 }}>
        {receipts.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No receipts.</p></div> : receipts.map((r) => (
          <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ minWidth: 0 }}><strong>{r.number}</strong> · {inr(r.amount)}<div className="bc-muted" style={{ fontSize: 13 }}>{r.method} · bill {billNo(r.ra_bill_id)}</div></div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
              <span className="bc-chip">{r.status}</span>
              {r.status === 'draft' && <button className="bc-btn" onClick={() => act(r, 'submit')}>Submit</button>}
              {r.status === 'submitted' && <button className="bc-btn" onClick={() => act(r, 'approve')}>Approve</button>}
              {r.status === 'submitted' && <button className="bc-btn" onClick={() => act(r, 'reject')}>Reject</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
