'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createInvoice,
  createPayment,
  getInvoice,
  getInvoiceAging,
  getReconciliation,
  getTaxSummary,
  invoiceAction,
  listInvoices,
  listProjects,
  listPurchaseOrders,
  listVendors,
  paymentAction,
  reconcileInvoice,
  type Invoice,
  type InvoiceAging,
  type InvoiceDetail,
  type Project,
  type PurchaseOrder,
  type ReconciliationView,
  type TaxSummary,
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
  const [recon, setRecon] = useState<ReconciliationView | null>(null);
  const [taxSummary, setTaxSummary] = useState<TaxSummary | null>(null);
  const [aging, setAging] = useState<InvoiceAging | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new invoice
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [poId, setPoId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [gstTreatment, setGstTreatment] = useState<'none' | 'intra' | 'inter'>('intra');
  const [tdsSection, setTdsSection] = useState('');
  const [tdsRate, setTdsRate] = useState('0');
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
    try {
      setInvoices(await listInvoices(activeOrg.id, projectId));
      setTaxSummary(await getTaxSummary(activeOrg.id, projectId).catch(() => null));
      setAging(await getInvoiceAging(activeOrg.id, projectId).catch(() => null));
      setPos(await listPurchaseOrders(activeOrg.id, projectId).catch(() => []));
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); setRecon(null); }, [load]);

  async function openInvoice(id: string) {
    if (!activeOrg) return;
    try {
      const detail = await getInvoice(activeOrg.id, id);
      setSelected(detail);
      // The three-way match only applies to invoices that cite a purchase order.
      setRecon(detail.invoice.po_id ? await getReconciliation(activeOrg.id, id).catch(() => null) : null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open invoice'); }
  }

  async function doReconcile(decision: 'accepted' | 'disputed') {
    if (!activeOrg || !selected) return;
    let note: string | undefined;
    if (decision === 'disputed') { const r = window.prompt('Reason for the dispute?'); if (!r) return; note = r; }
    try {
      await reconcileInvoice(activeOrg.id, selected.invoice.id, { decision, note });
      await openInvoice(selected.invoice.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs invoice:reconcile; the invoice creator cannot reconcile)'); }
  }

  async function addInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !vendorId || !desc.trim() || !(Number(amount) >= 0)) return;
    try {
      await createInvoice(activeOrg.id, {
        projectId, vendorId, poId: poId || undefined, description: desc.trim(), amount: Number(amount),
        gstRate: Number(gstRate) || 0, gstTreatment,
        tdsSection: tdsSection.trim() || undefined, tdsRate: Number(tdsRate) || 0,
      });
      setDesc(''); setAmount(''); setGstRate('18'); setGstTreatment('intra'); setTdsSection(''); setTdsRate('0'); setPoId('');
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

      {taxSummary && (Number(taxSummary.gstInput.total) > 0 || Number(taxSummary.tdsTotal) > 0) && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 15, marginTop: 0 }}>GST / TDS summary <span className="bc-muted" style={{ fontWeight: 400, fontSize: 13 }}>(approved invoices)</span></h2>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>Taxable <strong>{inr(taxSummary.taxable)}</strong></div>
            <div title="Input GST available as credit">GST input <strong>{inr(taxSummary.gstInput.total)}</strong>
              <span className="bc-muted" style={{ fontSize: 12 }}> (C {inr(taxSummary.gstInput.cgst)} · S {inr(taxSummary.gstInput.sgst)} · I {inr(taxSummary.gstInput.igst)})</span></div>
            <div title="TDS withheld, payable to the government">TDS withheld <strong>{inr(taxSummary.tdsTotal)}</strong></div>
            <div>Gross <strong>{inr(taxSummary.gross)}</strong></div>
            <div>Net payable <strong>{inr(taxSummary.netPayable)}</strong></div>
          </div>
          {taxSummary.tdsBySection.length > 0 && (
            <div className="bc-muted" style={{ fontSize: 13, marginTop: 8 }}>
              TDS by section: {taxSummary.tdsBySection.map((s) => `${s.section} ${inr(s.amount)}`).join(' · ')}
            </div>
          )}
        </div>
      )}

      {aging && aging.approvedCount > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Payables aging — approved invoices</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{inr(aging.outstanding)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Outstanding</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>of {inr(aging.totalPayable)} payable</div>
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: aging.overdueOutstanding > 0 ? '#b23b3b' : undefined }}>{inr(aging.overdueOutstanding)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Overdue</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>past due date</div>
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#1f7a4d' }}>{inr(aging.totalPaid)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Paid</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{aging.fullyPaid} settled · {aging.partiallyPaid} part · {aging.unpaid} unpaid</div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center' }}>
              <div className="bc-muted" style={{ fontSize: 11, marginBottom: 4, textAlign: 'right' }}>outstanding by age</div>
              <table style={{ fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr className="bc-muted">
                    <th style={{ padding: '0 8px', textAlign: 'right' }}>Current</th>
                    <th style={{ padding: '0 8px', textAlign: 'right' }}>1–30</th>
                    <th style={{ padding: '0 8px', textAlign: 'right' }}>31–60</th>
                    <th style={{ padding: '0 8px', textAlign: 'right', color: '#b23b3b' }}>60+</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '0 8px', textAlign: 'right' }}>{inr(aging.aging.current.amount)}</td>
                    <td style={{ padding: '0 8px', textAlign: 'right' }}>{inr(aging.aging.d1_30.amount)}</td>
                    <td style={{ padding: '0 8px', textAlign: 'right' }}>{inr(aging.aging.d31_60.amount)}</td>
                    <td style={{ padding: '0 8px', textAlign: 'right', color: aging.aging.d60plus.amount > 0 ? '#b23b3b' : undefined }}>{inr(aging.aging.d60plus.amount)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={addInvoice} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="bv">Vendor</label>
          <select id="bv" className="bc-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {vendors.length === 0 && <option value="">No vendors</option>}
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="bpo">PO (for 3-way match)</label>
          <select id="bpo" className="bc-input" value={poId} onChange={(e) => setPoId(e.target.value)}>
            <option value="">— none —</option>
            {pos.map((p) => <option key={p.id} value={p.id}>{p.number}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 180 }}><label className="bc-label" htmlFor="bd">Description</label><input id="bd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="ba">Taxable ₹</label><input id="ba" className="bc-input" style={{ width: 110 }} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="bg">GST %</label><input id="bg" className="bc-input" style={{ width: 70 }} value={gstRate} onChange={(e) => setGstRate(e.target.value)} inputMode="decimal" disabled={gstTreatment === 'none'} /></div>
        <div><label className="bc-label" htmlFor="bgt">GST type</label>
          <select id="bgt" className="bc-input" value={gstTreatment} onChange={(e) => setGstTreatment(e.target.value as 'none' | 'intra' | 'inter')}>
            <option value="intra">Intra (CGST+SGST)</option>
            <option value="inter">Inter (IGST)</option>
            <option value="none">No GST</option>
          </select>
        </div>
        <div><label className="bc-label" htmlFor="bts">TDS sec.</label><input id="bts" className="bc-input" style={{ width: 80 }} value={tdsSection} onChange={(e) => setTdsSection(e.target.value)} placeholder="194C" /></div>
        <div><label className="bc-label" htmlFor="btr">TDS %</label><input id="btr" className="bc-input" style={{ width: 70 }} value={tdsRate} onChange={(e) => setTdsRate(e.target.value)} inputMode="decimal" /></div>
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
              <div className="bc-card" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>Gross <strong>{inr(selected.gross)}</strong></div>
                  <div title="Tax deducted at source — withheld from the vendor">TDS <strong>−{inr(selected.tds)}</strong></div>
                  <div>Net payable <strong>{inr(selected.netPayable)}</strong></div>
                  <div>Paid <strong>{inr(selected.paid)}</strong></div>
                  <div>Outstanding <strong>{inr(selected.outstanding)}</strong></div>
                </div>
                <div className="bc-muted" style={{ fontSize: 13, marginTop: 8 }}>
                  Taxable {inr(selected.invoice.amount)}
                  {selected.invoice.gst_treatment === 'intra' && <> · CGST {inr(selected.invoice.cgst)} + SGST {inr(selected.invoice.sgst)}</>}
                  {selected.invoice.gst_treatment === 'inter' && <> · IGST {inr(selected.invoice.igst)}</>}
                  {selected.invoice.gst_treatment === 'none' && Number(selected.invoice.tax_amount) > 0 && <> · Tax {inr(selected.invoice.tax_amount)}</>}
                  {Number(selected.invoice.tds_amount) > 0 && <> · TDS {selected.invoice.tds_section ?? ''} @{selected.invoice.tds_rate}% = {inr(selected.invoice.tds_amount)}</>}
                </div>
              </div>

              {recon && (() => {
                const c = recon.computed;
                const label: Record<string, string> = {
                  matched: 'Matched', over_ordered: 'Over-billed vs PO',
                  over_received: 'Billed beyond goods received', under_billed: 'Goods received, not yet billed',
                };
                const tone: Record<string, string> = { matched: '#16794b', over_ordered: '#b42318', over_received: '#b54708', under_billed: '#475467' };
                return (
                  <div className="bc-card" style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <h3 style={{ fontSize: 14, margin: 0 }}>Reconciliation (3-way match) <span className="bc-muted" style={{ fontWeight: 400 }}>· PO {c.po_number}</span></h3>
                      <span className="bc-chip" style={{ color: tone[c.result], borderColor: tone[c.result] }}>{label[c.result] ?? c.result}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                      <div title="Σ qty × unit price on the PO">Ordered <strong>{inr(c.ordered_amount)}</strong></div>
                      <div title="Σ received qty × unit price">Received <strong>{inr(c.received_amount)}</strong></div>
                      <div title="This invoice + other committed invoices on the PO">Invoiced <strong>{inr(c.invoiced_amount)}</strong></div>
                    </div>
                    <div className="bc-muted" style={{ fontSize: 13, marginTop: 6 }}>
                      This invoice {inr(c.this_invoice_amount)}
                      {Number(c.other_invoiced_amount) > 0 && <> · others {inr(c.other_invoiced_amount)}</>}
                      {' · '}vs received {Number(c.received_variance) >= 0 ? '+' : ''}{inr(c.received_variance)}
                      {' · '}vs ordered {Number(c.ordered_variance) >= 0 ? '+' : ''}{inr(c.ordered_variance)}
                      {!c.vendor_matches && <> · <span style={{ color: '#b42318' }}>vendor differs from PO</span></>}
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                      {recon.reconciliation
                        ? <span className="bc-chip">Decision: {recon.reconciliation.decision}{recon.reconciliation.note ? ` — ${recon.reconciliation.note}` : ''}</span>
                        : <span className="bc-muted" style={{ fontSize: 13 }}>Not yet reconciled</span>}
                      <span style={{ flex: 1 }} />
                      <button className="bc-btn" onClick={() => doReconcile('accepted')}>Accept</button>
                      <button className="bc-btn" onClick={() => doReconcile('disputed')}>Dispute</button>
                    </div>
                  </div>
                );
              })()}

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
