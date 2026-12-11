'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addRfqItem,
  addRfqVendor,
  awardRfq,
  createRfq,
  getRfq,
  getRfqAnalytics,
  listProjects,
  listRfqs,
  listVendors,
  recordQuotation,
  sendRfq,
  type Project,
  type Quotation,
  type Rfq,
  type RfqAnalytics,
  type RfqDetail,
  type Vendor,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

export default function RfqsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [rfqs, setRfqs] = useState<Rfq[]>([]);
  const [analytics, setAnalytics] = useState<RfqAnalytics | null>(null);
  const [selected, setSelected] = useState<RfqDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new RFQ
  const [title, setTitle] = useState('');
  // add item / vendor to selected draft
  const [itemDesc, setItemDesc] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemUnit, setItemUnit] = useState('nos');
  const [addVendorId, setAddVendorId] = useState('');
  // quote entry
  const [quoteVendorId, setQuoteVendorId] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
    listVendors(activeOrg.id).then(setVendors).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [rs, an] = await Promise.all([
        listRfqs(activeOrg.id, projectId),
        getRfqAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setRfqs(rs);
      setAnalytics(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try {
      const d = await getRfq(activeOrg.id, id);
      setSelected(d);
      setPrices({});
      setQuoteVendorId(d.vendors[0]?.vendor_id ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to open RFQ'); }
  }

  async function addRfq(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    try {
      const r = await createRfq(activeOrg.id, { projectId, title: title.trim() });
      setTitle('');
      await load();
      await open(r.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs rfq:manage + project membership)'); }
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !itemDesc.trim() || !(Number(itemQty) > 0)) return;
    try {
      await addRfqItem(activeOrg.id, selected.rfq.id, { description: itemDesc.trim(), quantity: Number(itemQty), unit: itemUnit });
      setItemDesc(''); setItemQty('1');
      await open(selected.rfq.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (draft only)'); }
  }

  async function inviteVendor() {
    if (!activeOrg || !selected || !addVendorId) return;
    try { await addRfqVendor(activeOrg.id, selected.rfq.id, { vendorId: addVendorId }); setAddVendorId(''); await open(selected.rfq.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (draft only; vendor must exist)'); }
  }

  async function act(action: 'send') {
    if (!activeOrg || !selected) return;
    try { await sendRfq(activeOrg.id, selected.rfq.id, selected.rfq.version); await load(); await open(selected.rfq.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action} (needs ≥1 item and ≥1 vendor)`); }
  }

  async function submitQuote(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !quoteVendorId) return;
    const lines = selected.items
      .map((it) => ({ rfqItemId: it.id, unitPrice: Number(prices[it.id]) }))
      .filter((l) => Number.isFinite(l.unitPrice) && l.unitPrice >= 0);
    if (lines.length !== selected.items.length) { setError('Enter a unit price for every item'); return; }
    try { await recordQuotation(activeOrg.id, selected.rfq.id, { vendorId: quoteVendorId, lines }); await open(selected.rfq.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs rfq:quote; one quote per vendor)'); }
  }

  async function award(q: Quotation) {
    if (!activeOrg || !selected) return;
    try { await awardRfq(activeOrg.id, selected.rfq.id, q.id, selected.rfq.version); await load(); await open(selected.rfq.id); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to award'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const isDraft = selected?.rfq.status === 'draft';
  const isSent = selected?.rfq.status === 'sent';
  const quotedVendorIds = new Set((selected?.quotations ?? []).map((q) => q.vendor_id));

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>RFQs — vendor sourcing & comparison</h1>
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
            <strong>Sourcing — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} RFQ{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Open (awaiting award)</div><strong style={{ fontSize: 18, color: analytics.open > 0 ? '#8a6d1f' : undefined }}>{analytics.open}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Overdue</div><strong style={{ fontSize: 18, color: analytics.overdue > 0 ? '#b23b3b' : undefined }}>{analytics.overdue}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Awarded value</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{inr(analytics.awardedValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Vendor response</div><strong style={{ fontSize: 18 }}>{analytics.responseRate === null ? '—' : `${analytics.responseRate}%`}</strong> <span className="bc-muted" style={{ fontSize: 13 }}>({analytics.quotedTotal}/{analytics.invitedTotal})</span></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.awarded} awarded · {analytics.byStatus.sent} sent · {analytics.byStatus.draft} draft · {analytics.byStatus.cancelled} cancelled</div></div>
          </div>
        </div>
      )}

      <form onSubmit={addRfq} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 200 }}><label className="bc-label" htmlFor="rt">New RFQ title</label><input id="rt" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cement & steel supply" /></div>
        <button className="bc-btn" disabled={!title.trim()}>Create RFQ (draft)</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>RFQs</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {rfqs.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No RFQs.</p></div> : rfqs.map((r) => (
              <div key={r.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.rfq.id === r.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(r.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{r.number}</strong> · {r.title}</div>
                  <span className="bc-chip">{r.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.rfq.number} — ${selected.rfq.title}` : 'Select an RFQ'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick an RFQ to add items, invite vendors, send it, record quotations and award the cheapest.</p></div>
          ) : (
            <>
              {/* Items */}
              <div className="bc-card" style={{ marginBottom: 12 }}>
                <strong>Items</strong>
                <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
                  {selected.items.length === 0 ? <p className="bc-muted" style={{ margin: 0 }}>No items.</p> : selected.items.map((it) => (
                    <div key={it.id} style={{ fontSize: 14 }}>{it.description} — {Number(it.quantity)} {it.unit}</div>
                  ))}
                </div>
                {isDraft && (
                  <form onSubmit={addItem} style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginTop: 10 }}>
                    <div style={{ flex: 1, minWidth: 120 }}><label className="bc-label" htmlFor="ri">Item</label><input id="ri" className="bc-input" value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} /></div>
                    <div><label className="bc-label" htmlFor="rq">Qty</label><input id="rq" className="bc-input" style={{ width: 70 }} value={itemQty} onChange={(e) => setItemQty(e.target.value)} inputMode="decimal" /></div>
                    <div><label className="bc-label" htmlFor="ru">Unit</label><input id="ru" className="bc-input" style={{ width: 70 }} value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} /></div>
                    <button className="bc-btn" disabled={!itemDesc.trim() || !(Number(itemQty) > 0)}>Add</button>
                  </form>
                )}
              </div>

              {/* Vendors */}
              <div className="bc-card" style={{ marginBottom: 12 }}>
                <strong>Invited vendors</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  {selected.vendors.length === 0 ? <span className="bc-muted">None</span> : selected.vendors.map((v) => (
                    <span key={v.id} className="bc-chip">{v.vendor_name} · {v.status}</span>
                  ))}
                </div>
                {isDraft && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 10 }}>
                    <div><label className="bc-label" htmlFor="rv">Invite vendor</label>
                      <select id="rv" className="bc-input" value={addVendorId} onChange={(e) => setAddVendorId(e.target.value)}>
                        <option value="">— pick —</option>
                        {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </select>
                    </div>
                    <button className="bc-btn" onClick={inviteVendor} disabled={!addVendorId}>Invite</button>
                  </div>
                )}
              </div>

              {isDraft && (
                <div style={{ marginBottom: 12 }}>
                  <button className="bc-btn" onClick={() => act('send')} disabled={selected.items.length === 0 || selected.vendors.length === 0}>Send RFQ to vendors</button>
                </div>
              )}

              {/* Quote entry while sent */}
              {isSent && selected.items.length > 0 && (
                <form onSubmit={submitQuote} className="bc-card" style={{ marginBottom: 12 }}>
                  <strong>Record a quotation</strong>
                  <div style={{ marginTop: 8 }}>
                    <label className="bc-label" htmlFor="qv">Vendor</label>
                    <select id="qv" className="bc-input" style={{ maxWidth: 260 }} value={quoteVendorId} onChange={(e) => setQuoteVendorId(e.target.value)}>
                      {selected.vendors.map((v) => <option key={v.vendor_id} value={v.vendor_id} disabled={quotedVendorIds.has(v.vendor_id)}>{v.vendor_name}{quotedVendorIds.has(v.vendor_id) ? ' (quoted)' : ''}</option>)}
                    </select>
                  </div>
                  <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                    {selected.items.map((it) => (
                      <div key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={{ flex: 1, fontSize: 14 }}>{it.description} <span className="bc-muted">({Number(it.quantity)} {it.unit})</span></span>
                        <input className="bc-input" style={{ width: 120 }} placeholder="unit price" inputMode="decimal"
                          value={prices[it.id] ?? ''} onChange={(e) => setPrices((p) => ({ ...p, [it.id]: e.target.value }))} />
                      </div>
                    ))}
                  </div>
                  <button className="bc-btn" style={{ marginTop: 10 }} disabled={!quoteVendorId}>Submit quotation</button>
                </form>
              )}

              {/* Comparison */}
              {(isSent || selected.rfq.status === 'awarded') && (
                <div className="bc-card">
                  <strong>Comparison {selected.quotations.length > 0 && <span className="bc-muted" style={{ fontWeight: 400 }}>· cheapest first</span>}</strong>
                  <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                    {selected.quotations.length === 0 ? <p className="bc-muted" style={{ margin: 0 }}>No quotations yet.</p> : selected.quotations.map((q, i) => {
                      const isWinner = selected.rfq.awarded_quote_id === q.id;
                      return (
                        <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 6, background: isWinner ? 'rgba(31,122,77,0.1)' : i === 0 ? 'rgba(0,0,0,0.03)' : 'transparent' }}>
                          <div><strong>{q.vendor_name}</strong> · {inr(q.total)}{q.lead_time_days != null && <span className="bc-muted" style={{ fontSize: 13 }}> · {q.lead_time_days}d lead</span>}{q.status === 'withdrawn' && <span className="bc-muted"> · withdrawn</span>}</div>
                          {isWinner ? <span className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>awarded</span>
                            : isSent && q.status === 'submitted' ? <button className="bc-btn" onClick={() => award(q)}>Award</button> : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
