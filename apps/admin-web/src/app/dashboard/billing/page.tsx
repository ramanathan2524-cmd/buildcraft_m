'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createInvoice,
  createPayment,
  getInvoice,
  invoiceAction,
  listInvoices,
  listProjects,
  listVendors,
  paymentAction,
  type Invoice,
  type InvoiceDetail,
  type Project,
  type Vendor,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;
const total = (inv: Invoice) => Number(inv.amount) + Number(inv.tax_amount);

export default function BillingPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selected, setSelected] = useState<InvoiceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new invoice
  const [vendorId, setVendorId] = useState('');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [tax, setTax] = useState('0');
  // new payment
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('bank');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
    listVendors(activeOrg.id).then((v) => { setVendors(v); setVendorId((c) => c || v[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try { setInvoices(await listInvoices(activeOrg.id, projectId)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function openInvoice(id: string) {
    if (!activeOrg) return;
    try { setSelected(await getInvoice(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open invoice'); }
  }

  async function addInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !vendorId || !desc.trim() || !(Number(amount) >= 0)) return;
    try {
      await createInvoice(activeOrg.id, { projectId, vendorId, description: desc.trim(), amount: Number(amount), taxAmount: Number(tax) || 0 });
      setDesc(''); setAmount(''); setTax('0');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs invoice:create + project membership)'); }
  }

  async function invAct(inv: Invoice, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await invoiceAction(activeOrg.id, inv.id, action, inv.version, body); await load(); if (selected?.invoice.id === inv.id) await openInvoice(inv.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  async function addPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !(Number(payAmt) > 0)) return;
    try {
      await createPayment(activeOrg.id, { invoiceId: selected.invoice.id, amount: Number(payAmt), method: payMethod });
      setPayAmt('');
      await openInvoice(selected.invoice.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs payment:create + project membership)'); }
  }

  async function payAct(paymentId: string, version: number, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg || !selected) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await paymentAction(activeOrg.id, paymentId, action, version, body); await openInvoice(selected.invoice.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await openInvoice(selected.invoice.id); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name ?? '—';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Billing &amp; payments</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="bp">Project</label>
        <select id="bp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <form onSubmit={addInvoice} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="bv">Vendor</label>
          <select id="bv" className="bc-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {vendors.length === 0 && <option value="">No vendors</option>}
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 180 }}><label className="bc-label" htmlFor="bd">Description</label><input id="bd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="ba">Amount ₹</label><input id="ba" className="bc-input" style={{ width: 110 }} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="bt">Tax ₹</label><input id="bt" className="bc-input" style={{ width: 90 }} value={tax} onChange={(e) => setTax(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={!vendorId || !desc.trim() || !(Number(amount) >= 0)}>Raise invoice</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Vendor invoices</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {invoices.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No invoices.</p></div> : invoices.map((inv) => (
              <div key={inv.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.invoice.id === inv.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => openInvoice(inv.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{inv.number}</strong> · {vendorName(inv.vendor_id)}<div className="bc-muted" style={{ fontSize: 13 }}>{inv.description} · {inr(total(inv))}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <span className="bc-chip">{inv.status}</span>
                    {inv.status === 'draft' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); invAct(inv, 'submit'); }}>Submit</button>}
                    {inv.status === 'submitted' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); invAct(inv, 'approve'); }}>Approve</button>}
                    {inv.status === 'submitted' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); invAct(inv, 'reject'); }}>Reject</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.invoice.number} — payments` : 'Select an invoice'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick an invoice to view and record payments.</p></div>
          ) : (
            <>
              <div className="bc-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
                <div>Total <strong>{inr(total(selected.invoice))}</strong></div>
                <div>Paid <strong>{inr(selected.paid)}</strong></div>
                <div>Outstanding <strong>{inr(selected.outstanding)}</strong></div>
              </div>

              {selected.invoice.status === 'approved' && Number(selected.outstanding) > 0 && (
                <form onSubmit={addPayment} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                  <div><label className="bc-label" htmlFor="pa">Pay ₹</label><input id="pa" className="bc-input" style={{ width: 110 }} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} inputMode="decimal" /></div>
                  <div><label className="bc-label" htmlFor="pm">Method</label>
                    <select id="pm" className="bc-input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      {['bank', 'cash', 'cheque', 'upi', 'card'].map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <button className="bc-btn" disabled={!(Number(payAmt) > 0)}>Record payment</button>
                </form>
              )}
              {selected.invoice.status !== 'approved' && <p className="bc-muted">Payments can be recorded once the invoice is approved.</p>}

              <div style={{ display: 'grid', gap: 10 }}>
                {selected.payments.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No payments.</p></div> : selected.payments.map((p) => (
                  <div key={p.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div><strong>{p.number}</strong> · {inr(p.amount)}<div className="bc-muted" style={{ fontSize: 13 }}>{p.method}</div></div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span className="bc-chip">{p.status}</span>
                      {p.status === 'draft' && <button className="bc-btn" onClick={() => payAct(p.id, p.version, 'submit')}>Submit</button>}
                      {p.status === 'submitted' && <button className="bc-btn" onClick={() => payAct(p.id, p.version, 'approve')}>Approve</button>}
                      {p.status === 'submitted' && <button className="bc-btn" onClick={() => payAct(p.id, p.version, 'reject')}>Reject</button>}
                    </div>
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
