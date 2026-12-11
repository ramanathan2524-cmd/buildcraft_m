'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createReceipt,
  getBillSettlement,
  getReceiptAnalytics,
  listProjects,
  listRaBills,
  listReceipts,
  receiptAction,
  type Project,
  type RaBill,
  type Receipt,
  type ReceiptAnalytics,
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
  const [analytics, setAnalytics] = useState<ReceiptAnalytics | null>(null);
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
      const [bs, rs, an] = await Promise.all([
        listRaBills(activeOrg.id, projectId),
        listReceipts(activeOrg.id, projectId),
        getReceiptAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      const certified = bs.filter((b) => b.status === 'certified');
      setBills(certified);
      setBillId((v) => v || certified[0]?.id || '');
      setReceipts(rs);
      setAnalytics(an);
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

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Collection — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} receipt{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Collected</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{inr(analytics.collected)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Awaiting approval</div><strong style={{ fontSize: 18, color: analytics.pendingApproval > 0 ? '#8a6d1f' : undefined }}>{inr(analytics.pendingApproval)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>In draft</div><strong style={{ fontSize: 18 }}>{inr(analytics.draftValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.approved} approved · {analytics.byStatus.submitted} submitted · {analytics.byStatus.draft} draft · {analytics.byStatus.rejected} rejected</div></div>
          </div>
          {analytics.byMethod.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {analytics.byMethod.map((m) => (
                <span key={m.method} className="bc-chip">{m.method}: {inr(m.amount)} ({m.count})</span>
              ))}
            </div>
          )}
        </div>
      )}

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
