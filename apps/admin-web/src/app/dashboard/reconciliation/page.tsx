'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  getReconciliation,
  getReconciliationAnalytics,
  listInvoices,
  listProjects,
  listReconciliations,
  reconcileInvoice,
  type Invoice,
  type Project,
  type Reconciliation,
  type ReconciliationAnalytics,
  type ReconciliationView,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;
const RESULT_TONE: Record<string, string> = {
  matched: '#1f7a4d', over_ordered: '#b23b3b', over_received: '#b23b3b', under_billed: '#8a6d1f',
};
const resultLabel = (r: string) => r.replace(/_/g, ' ');

export default function ReconciliationPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [recs, setRecs] = useState<Reconciliation[]>([]);
  const [analytics, setAnalytics] = useState<ReconciliationAnalytics | null>(null);
  const [view, setView] = useState<ReconciliationView | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [inv, rs, an] = await Promise.all([
        listInvoices(activeOrg.id, projectId),
        listReconciliations(activeOrg.id, projectId),
        getReconciliationAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setInvoices(inv.filter((i) => i.po_id)); // only PO-linked invoices can be reconciled
      setRecs(rs);
      setAnalytics(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setView(null); }, [load]);

  async function open(invoiceId: string) {
    if (!activeOrg) return;
    try { setView(await getReconciliation(activeOrg.id, invoiceId)); setNote(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load the three-way match'); }
  }

  async function decide(decision: 'accepted' | 'disputed') {
    if (!activeOrg || !view) return;
    if (decision === 'disputed' && !note.trim()) { setError('A disputed reconciliation needs a note'); return; }
    try {
      await reconcileInvoice(activeOrg.id, view.invoice.id, { decision, note: note.trim() || undefined });
      await open(view.invoice.id);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs invoice:reconcile; not your own invoice)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Invoice reconciliation — three-way match</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="xp">Project</label>
        <select id="xp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>AP control — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} reconciled</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Exceptions</div><strong style={{ fontSize: 18, color: analytics.exceptions > 0 ? '#b23b3b' : '#1f7a4d' }}>{analytics.exceptions}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Disputed</div><strong style={{ fontSize: 18, color: analytics.disputed > 0 ? '#b23b3b' : undefined }}>{analytics.disputed}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Over-billing exposure</div><strong style={{ fontSize: 18, color: analytics.overBilledExposure > 0 ? '#b23b3b' : undefined }}>{inr(analytics.overBilledExposure)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Result mix</div><div style={{ fontSize: 13 }}>{analytics.byResult.matched} matched · {analytics.byResult.over_ordered} over-ordered · {analytics.byResult.over_received} over-received · {analytics.byResult.under_billed} under-billed</div></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Decision mix</div><div style={{ fontSize: 13 }}>{analytics.byDecision.accepted} accepted · {analytics.byDecision.disputed} disputed · {analytics.byDecision.pending} pending</div></div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>PO-linked invoices</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {invoices.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No PO-linked invoices to reconcile.</p></div> : invoices.map((i) => {
              const rec = recs.find((r) => r.invoice_id === i.id);
              return (
                <div key={i.id} className="bc-card" style={{ cursor: 'pointer', outline: view?.invoice.id === i.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(i.id)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ minWidth: 0 }}><strong>{i.number}</strong> · {inr(i.amount)}<div className="bc-muted" style={{ fontSize: 13 }}>{i.status}</div></div>
                    {rec ? <span className="bc-chip" style={{ color: RESULT_TONE[rec.result] }}>{rec.decision}</span> : <span className="bc-chip">unreconciled</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{view ? `${view.invoice.number} — three-way match` : 'Select an invoice'}</h2>
          {!view ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a PO-linked invoice to compare ordered vs received vs invoiced and accept or dispute it.</p></div>
          ) : (
            <>
              <div className="bc-card" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                  <strong>PO {view.computed.po_number}</strong>
                  <span className="bc-chip" style={{ color: RESULT_TONE[view.computed.result], fontWeight: 600 }}>{resultLabel(view.computed.result)}</span>
                </div>
                <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
                  <div><div className="bc-muted" style={{ fontSize: 13 }}>Ordered</div><strong>{inr(view.computed.ordered_amount)}</strong></div>
                  <div><div className="bc-muted" style={{ fontSize: 13 }}>Received</div><strong>{inr(view.computed.received_amount)}</strong></div>
                  <div><div className="bc-muted" style={{ fontSize: 13 }}>Invoiced (all)</div><strong>{inr(view.computed.invoiced_amount)}</strong><div className="bc-muted" style={{ fontSize: 12 }}>this {inr(view.computed.this_invoice_amount)} + other {inr(view.computed.other_invoiced_amount)}</div></div>
                  <div><div className="bc-muted" style={{ fontSize: 13 }}>vs ordered</div><strong style={{ color: Number(view.computed.ordered_variance) > 0 ? '#b23b3b' : undefined }}>{inr(view.computed.ordered_variance)}</strong></div>
                  <div><div className="bc-muted" style={{ fontSize: 13 }}>vs received</div><strong style={{ color: Number(view.computed.received_variance) > 0 ? '#b23b3b' : undefined }}>{inr(view.computed.received_variance)}</strong></div>
                </div>
                {!view.computed.vendor_matches && <p className="bc-error" style={{ marginBottom: 0, marginTop: 10 }}>⚠ The invoice vendor does not match the PO vendor.</p>}
              </div>

              {view.reconciliation ? (
                <div className="bc-card">
                  <div>Decision: <strong>{view.reconciliation.decision}</strong> · result snapshot <strong>{resultLabel(view.reconciliation.result)}</strong></div>
                  {view.reconciliation.note && <p className="bc-muted" style={{ fontSize: 13, marginBottom: 0 }}>Note: {view.reconciliation.note}</p>}
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button className="bc-btn" onClick={() => decide('accepted')}>Re-accept</button>
                  </div>
                </div>
              ) : (
                <div className="bc-card">
                  <label className="bc-label" htmlFor="xn">Note (required to dispute)</label>
                  <input id="xn" className="bc-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. short-received / billed beyond PO" />
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button className="bc-btn" onClick={() => decide('accepted')}>Accept</button>
                    <button className="bc-btn" onClick={() => decide('disputed')} disabled={!note.trim()}>Dispute</button>
                  </div>
                  <p className="bc-muted" style={{ fontSize: 13, marginTop: 8, marginBottom: 0 }}>Maker-checker: you cannot reconcile an invoice you created.</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
