'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  consumeStock,
  createPurchaseOrder,
  getInventoryAnalytics,
  getPurchaseOrder,
  issuePurchaseOrder,
  listInventory,
  listProjects,
  listPurchaseOrders,
  listVendors,
  receivePurchaseOrder,
  revokePurchaseOrderShare,
  sharePurchaseOrder,
  type InventoryAnalytics,
  type PurchaseOrder,
  type Project,
  type StockBalance,
  type Vendor,
} from '@/lib/api';

export default function InventoryPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [analytics, setAnalytics] = useState<InventoryAnalytics | null>(null);
  const [vendorId, setVendorId] = useState('');
  const [desc, setDesc] = useState('');
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [shareLink, setShareLink] = useState<{ poId: string; url: string } | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
    listVendors(activeOrg.id).then((v) => { setVendors(v); setVendorId((c) => c || v[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [p, b, an] = await Promise.all([
        listPurchaseOrders(activeOrg.id, projectId),
        listInventory(activeOrg.id, projectId),
        getInventoryAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setPos(p); setBalances(b); setAnalytics(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  async function createPo(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !vendorId || !desc.trim()) return;
    try {
      await createPurchaseOrder(activeOrg.id, { projectId, vendorId, items: [{ description: desc.trim(), quantity: Number(qty) || 1, unit: 'nos', unitPrice: Number(price) || 0 }] });
      setDesc(''); setQty('1'); setPrice('0');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs po:create)'); }
  }
  async function issue(po: PurchaseOrder) {
    if (!activeOrg) return;
    try { await issuePurchaseOrder(activeOrg.id, po.id, po.version); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }
  async function receiveAll(po: PurchaseOrder) {
    if (!activeOrg) return;
    try {
      const { items } = await getPurchaseOrder(activeOrg.id, po.id);
      const lines = items
        .map((i) => ({ poItemId: i.id, quantityReceived: Number(i.quantity) - Number(i.received_qty) }))
        .filter((l) => l.quantityReceived > 0);
      if (lines.length === 0) return;
      await receivePurchaseOrder(activeOrg.id, po.id, lines);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs grn:create)'); await load(); }
  }
  async function share(po: PurchaseOrder) {
    if (!activeOrg) return;
    try {
      const { token } = await sharePurchaseOrder(activeOrg.id, po.id);
      setShareLink({ poId: po.id, url: `${window.location.origin}/public/purchase-orders/${token}` });
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs po:create)'); }
  }
  async function revokeShare(po: PurchaseOrder) {
    if (!activeOrg) return;
    try { await revokePurchaseOrderShare(activeOrg.id, po.id); if (shareLink?.poId === po.id) setShareLink(null); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }
  async function consume(b: StockBalance) {
    if (!activeOrg) return;
    const q = window.prompt(`Consume how much ${b.item_key}? (available ${b.balance})`);
    if (!q) return;
    try { await consumeStock(activeOrg.id, { projectId, itemKey: b.item_key, quantity: Number(q), unit: b.unit }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed'); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Inventory &amp; purchase orders</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="ip">Project</label>
        <select id="ip" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {analytics && analytics.totalItems > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Stock position — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.totalItems} item{analytics.totalItems === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>In stock</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{analytics.inStock}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Depleted</div><strong style={{ fontSize: 18, color: analytics.depleted > 0 ? '#8a6d1f' : undefined }}>{analytics.depleted}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Negative (over-consumed)</div><strong style={{ fontSize: 18, color: analytics.negative > 0 ? '#b23b3b' : undefined }}>{analytics.negative}</strong></div>
          </div>
          {analytics.negativeItems.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="bc-muted" style={{ fontSize: 13, marginBottom: 4 }}>Needs reconciling (negative balance):</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {analytics.negativeItems.map((it) => (
                  <span key={it.item_key} className="bc-chip" style={{ color: '#b23b3b' }}>{it.item_key}: {it.balance} {it.unit}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <form onSubmit={createPo} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
        <div><label className="bc-label" htmlFor="pv">Vendor</label>
          <select id="pv" className="bc-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {vendors.length === 0 && <option value="">No vendors</option>}
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}><label className="bc-label" htmlFor="pd">Item</label><input id="pd" className="bc-input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="pq">Qty</label><input id="pq" className="bc-input" style={{ width: 80 }} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="pp2">Unit ₹</label><input id="pp2" className="bc-input" style={{ width: 90 }} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <button className="bc-btn" disabled={!vendorId || !desc.trim()}>Create PO</button>
      </form>

      <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Purchase orders</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {pos.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No POs.</p></div> : pos.map((po) => (
              <div key={po.id} className="bc-card" style={{ display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div><strong>{po.number}</strong> · ₹{Number(po.total).toLocaleString('en-IN')}</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="bc-chip">{po.status}</span>
                    {po.status === 'draft' && <button className="bc-btn" onClick={() => issue(po)}>Issue</button>}
                    {po.status === 'issued' && <button className="bc-btn" onClick={() => receiveAll(po)}>Receive all</button>}
                    {(po.status === 'issued' || po.status === 'received') && <button className="bc-btn" onClick={() => share(po)}>Share to vendor</button>}
                  </div>
                </div>
                {shareLink?.poId === po.id && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                    <input className="bc-input" readOnly value={shareLink.url} style={{ flex: 1 }} onFocus={(e) => e.target.select()} />
                    <button className="bc-btn" onClick={() => void navigator.clipboard?.writeText(shareLink.url)}>Copy</button>
                    <button className="bc-btn" onClick={() => revokeShare(po)}>Revoke</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>Stock on hand</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {balances.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No stock.</p></div> : balances.map((b) => (
              <div key={b.item_key} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div><strong>{b.item_key}</strong> — {Number(b.balance)} {b.unit}</div>
                <button className="bc-btn" onClick={() => consume(b)} disabled={Number(b.balance) <= 0}>Consume</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
