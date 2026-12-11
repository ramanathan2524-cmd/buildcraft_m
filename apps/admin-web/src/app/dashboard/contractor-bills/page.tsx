'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  contractorBillAction,
  contractorBillPaymentAction,
  createContractorBill,
  createContractorBillPayment,
  getContractorBill,
  getContractorBillAnalytics,
  getContractorBillSettlement,
  listContractorBills,
  listContracts,
  listProjects,
  listVendors,
  type Contract,
  type ContractorBill,
  type ContractorBillAnalytics,
  type ContractorBillDetail,
  type ContractorBillSettlement,
  type Project,
  type Vendor,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function ContractorBillsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [bills, setBills] = useState<ContractorBill[]>([]);
  const [analytics, setAnalytics] = useState<ContractorBillAnalytics | null>(null);
  const [selected, setSelected] = useState<ContractorBillDetail | null>(null);
  const [settlement, setSettlement] = useState<ContractorBillSettlement | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('bank');
  const [error, setError] = useState<string | null>(null);

  // new bill
  const [vendorId, setVendorId] = useState('');
  const [contractId, setContractId] = useState('');
  const [desc, setDesc] = useState('');
  const [gross, setGross] = useState('');
  const [retPct, setRetPct] = useState('5');
  const [gstRate, setGstRate] = useState('18');
  const [gstTreatment, setGstTreatment] = useState<'none' | 'intra' | 'inter'>('intra');
  const [tdsSection, setTdsSection] = useState('');
  const [tdsRate, setTdsRate] = useState('0');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
    listVendors(activeOrg.id).then((v) => { setVendors(v); setVendorId((c) => c || v[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [cs, bs, an] = await Promise.all([
        listContracts(activeOrg.id, projectId),
        listContractorBills(activeOrg.id, projectId),
        getContractorBillAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setContracts(cs.filter((c) => c.status === 'active'));
      setBills(bs);
      setAnalytics(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try {
      const det = await getContractorBill(activeOrg.id, id);
      setSelected(det);
      setSettlement(det.bill.status === 'certified' ? await getContractorBillSettlement(activeOrg.id, id).catch(() => null) : null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open bill'); }
  }

  async function addPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !(Number(payAmt) > 0)) return;
    try {
      await createContractorBillPayment(activeOrg.id, selected.bill.id, { amount: Number(payAmt), method: payMethod });
      setPayAmt('');
      await open(selected.bill.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs payment:create + project membership)'); }
  }

  async function payAct(paymentId: string, version: number, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg || !selected) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await contractorBillPaymentAction(activeOrg.id, paymentId, action, version, body); await open(selected.bill.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await open(selected.bill.id); }
  }

  async function addBill(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !vendorId || !desc.trim() || !(Number(gross) >= 0)) return;
    try {
      await createContractorBill(activeOrg.id, projectId, {
        vendorId, contractId: contractId || undefined, description: desc.trim(), grossAmount: Number(gross), retentionPct: Number(retPct) || 0,
        gstRate: Number(gstRate) || 0, gstTreatment, tdsSection: tdsSection.trim() || undefined, tdsRate: Number(tdsRate) || 0,
      });
      setDesc(''); setGross(''); setGstRate('18'); setGstTreatment('intra'); setTdsSection(''); setTdsRate('0');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs contractorbill:create + project membership)'); }
  }

  async function act(bill: ContractorBill, action: 'submit' | 'certify' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') { const r = window.prompt('Reason for rejection?'); if (r === null) return; body = { rejectReason: r }; }
    try { await contractorBillAction(activeOrg.id, bill.id, action, bill.version, body); await load(); if (selected?.bill.id === bill.id) await open(bill.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name ?? '—';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Contractor bills — subcontractor progress billing</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="cp">Project</label>
        <select id="cp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Payable certification — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} bill{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Certified gross</div><strong style={{ fontSize: 18 }}>{inr(analytics.certifiedGross)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Certified payable</div><strong style={{ fontSize: 18, color: '#b23b3b' }}>{inr(analytics.certifiedPayable)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Retention held</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{inr(analytics.retentionHeld)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Pipeline (submitted / draft)</div><strong style={{ fontSize: 18, color: analytics.submittedGross > 0 ? '#8a6d1f' : undefined }}>{inr(analytics.submittedGross)}</strong> <span className="bc-muted">/ {inr(analytics.draftGross)}</span></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.certified} certified · {analytics.byStatus.submitted} submitted · {analytics.byStatus.draft} draft · {analytics.byStatus.rejected} rejected</div></div>
          </div>
        </div>
      )}

      <form onSubmit={addBill} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="cv">Subcontractor</label>
          <select id="cv" className="bc-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {vendors.length === 0 && <option value="">No vendors</option>}
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="cc">Subcontract (optional)</label>
          <select id="cc" className="bc-input" value={contractId} onChange={(e) => setContractId(e.target.value)}>
            <option value="">— none —</option>
            {contracts.map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 150 }}><label className="bc-label" htmlFor="cd">Description</label><input id="cd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="cg">Gross ₹</label><input id="cg" className="bc-input" style={{ width: 110 }} value={gross} onChange={(e) => setGross(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="cr">Retention %</label><input id="cr" className="bc-input" style={{ width: 80 }} value={retPct} onChange={(e) => setRetPct(e.target.value)} inputMode="decimal" /></div>
        <div><label className="bc-label" htmlFor="cgst">GST %</label><input id="cgst" className="bc-input" style={{ width: 66 }} value={gstRate} onChange={(e) => setGstRate(e.target.value)} inputMode="decimal" disabled={gstTreatment === 'none'} /></div>
        <div><label className="bc-label" htmlFor="cgt">GST type</label>
          <select id="cgt" className="bc-input" value={gstTreatment} onChange={(e) => setGstTreatment(e.target.value as 'none' | 'intra' | 'inter')}>
            <option value="intra">Intra</option>
            <option value="inter">Inter</option>
            <option value="none">None</option>
          </select>
        </div>
        <div><label className="bc-label" htmlFor="cts">TDS sec.</label><input id="cts" className="bc-input" style={{ width: 76 }} value={tdsSection} onChange={(e) => setTdsSection(e.target.value)} placeholder="194C" /></div>
        <div><label className="bc-label" htmlFor="ctr">TDS %</label><input id="ctr" className="bc-input" style={{ width: 66 }} value={tdsRate} onChange={(e) => setTdsRate(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={!vendorId || !desc.trim() || !(Number(gross) >= 0)}>Prepare bill</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Contractor bills</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {bills.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No bills.</p></div> : bills.map((b) => (
              <div key={b.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.bill.id === b.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(b.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{b.number}</strong> · {vendorName(b.vendor_id)}<div className="bc-muted" style={{ fontSize: 13 }}>Gross {inr(b.gross_amount)} · net payable {inr(b.net_payable)}</div></div>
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
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a bill to see its retention, GST/TDS split and net payable to the subcontractor.</p></div>
          ) : (
            <>
              <div className="bc-card" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>Gross <strong>{inr(selected.bill.gross_amount)}</strong></div>
                  {Number(selected.bill.gst_amount) > 0 && <div>+ GST <strong>{inr(selected.bill.gst_amount)}</strong></div>}
                  <div title="Gross work value + input GST charged by the subcontractor">Bill value <strong>{inr(selected.grossInclGst)}</strong></div>
                  <div>− Retention ({Number(selected.bill.retention_pct)}%) <strong>{inr(selected.bill.retention_amount)}</strong></div>
                  {Number(selected.bill.tds_amount) > 0 && <div title="TDS we deduct at source">− TDS <strong>{inr(selected.bill.tds_amount)}</strong></div>}
                  <div>Net payable <strong>{inr(selected.bill.net_payable)}</strong></div>
                </div>
                {selected.bill.gst_treatment !== 'none' && (
                  <div className="bc-muted" style={{ fontSize: 13, marginTop: 8 }}>
                    {selected.bill.gst_treatment === 'intra'
                      ? <>CGST {inr(selected.bill.cgst)} + SGST {inr(selected.bill.sgst)} @ {Number(selected.bill.gst_rate)}%</>
                      : <>IGST {inr(selected.bill.igst)} @ {Number(selected.bill.gst_rate)}%</>}
                    {Number(selected.bill.tds_amount) > 0 && <> · TDS {selected.bill.tds_section ?? ''} @{Number(selected.bill.tds_rate)}%</>}
                  </div>
                )}
              </div>
              {selected.contractRevisedValue !== null && (
                <div className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                  <div>Revised subcontract <strong>{inr(selected.contractRevisedValue)}</strong></div>
                  <div>Certified to date <strong>{inr(selected.certifiedToDate ?? '0')}</strong></div>
                  <div>Remaining <strong>{inr(selected.remainingToCertify ?? '0')}</strong></div>
                </div>
              )}

              {selected.bill.status !== 'certified' ? (
                <p className="bc-muted">Payments can be recorded once the bill is certified.</p>
              ) : settlement && (
                <>
                  <div className="bc-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
                    <div>Net payable <strong>{inr(settlement.netPayable)}</strong></div>
                    <div>Paid <strong>{inr(settlement.paid)}</strong></div>
                    <div>Outstanding <strong>{inr(settlement.outstanding)}</strong></div>
                  </div>

                  {Number(settlement.outstanding) > 0 && (
                    <form onSubmit={addPayment} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                      <div><label className="bc-label" htmlFor="cpa">Pay ₹</label><input id="cpa" className="bc-input" style={{ width: 120 }} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} inputMode="decimal" /></div>
                      <div><label className="bc-label" htmlFor="cpm">Method</label>
                        <select id="cpm" className="bc-input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                          {['bank', 'cash', 'cheque', 'upi', 'card'].map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <button className="bc-btn" disabled={!(Number(payAmt) > 0)}>Record payment</button>
                    </form>
                  )}

                  <div style={{ display: 'grid', gap: 10 }}>
                    {settlement.payments.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No payments.</p></div> : settlement.payments.map((p) => (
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
            </>
          )}
        </div>
      </div>
    </section>
  );
}
