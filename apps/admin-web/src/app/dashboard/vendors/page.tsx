'use client';

import { useEffect, useState } from 'react';
import {
  deleteVendorRating, listVendorRatings, listVendorScores, rateVendor, type VendorMarks, type VendorRating, type VendorScore,
} from '@/lib/api';
import { day, rupees } from '../land/format';
import { useOrg } from '../OrgProvider';
import { problem } from '../studio';
import '../studio.css';

const MARKS = { quality: 'Quality', timing: 'On time', price: 'Price', service: 'Service' } as const;
type Mark = keyof typeof MARKS;
const WORDS = ['', 'Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
const one = (n: number) => n.toFixed(1).replace(/\.0$/, '');

export default function VendorsPage() {
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const canRate = !permissions || permissions.includes('grn:create');
  const [vendors, setVendors] = useState<VendorScore[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    let live = true;
    setVendors(null);
    listVendorScores(orgId).then((v) => { if (live) { setVendors(v); setOpenId(v[0]?.id ?? null); } }).catch((e) => live && setError(problem(e)));
    return () => { live = false; };
  }, [orgId]);

  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;
  const shown = vendors?.filter((v) => v.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const open = vendors?.find((v) => v.id === openId);
  return (
    <section className="st">
      <div className="st-head">
        <div><h1>Vendor scores</h1><p>How each supplier has done, from your orders, quotations and ratings.</p></div>
        <label><span className="bc-label">Find a vendor</span><input className="bc-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {!vendors && !error && <p className="bc-muted">Loading…</p>}
      {vendors?.length === 0 && <p className="st-soft">No vendors yet. Add them under Procurement.</p>}
      {vendors && vendors.length > 0 && (
        <div className="st-split">
          <div className="st-pick">
            {shown.length === 0 && <p className="st-soft">No vendor with that name.</p>}
            {shown.map((v) => (
              <button key={v.id} aria-current={v.id === openId} onClick={() => setOpenId(v.id)}>
                <span><strong>{v.name}</strong><small>{v.orders ? `${v.orders} order${v.orders === 1 ? '' : 's'}, ${rupees(v.ordered_value)}` : 'No orders yet'}</small></span>
                <span className={`st-tag ${v.rating == null ? '' : v.rating >= 4 ? 'good' : v.rating >= 2.5 ? 'ok' : 'bad'}`}>{v.rating == null ? 'Not rated' : `${one(v.rating)} of 5`}</span>
              </button>
            ))}
          </div>
          {open && <Details key={open.id} orgId={orgId} vendor={open} canRate={canRate} onChange={setVendors} />}
        </div>
      )}
    </section>
  );
}

function Details({ orgId, vendor: v, canRate, onChange }: { orgId: string; vendor: VendorScore; canRate: boolean; onChange: (v: VendorScore[]) => void }) {
  const [ratings, setRatings] = useState<VendorRating[] | null>(null);
  const [marks, setMarks] = useState<Record<Mark, number>>({ quality: 0, timing: 0, price: 0, service: 0 });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { listVendorRatings(orgId, v.id).then(setRatings).catch((e) => setError(problem(e))); }, [orgId, v.id]);
  const run = async (work: () => Promise<VendorScore[]>) => {
    setBusy(true);
    setError(null);
    try { onChange(await work()); setRatings(await listVendorRatings(orgId, v.id)); return true; } catch (e) { setError(problem(e)); return false; } finally { setBusy(false); }
  };
  const facts: [string, string | null][] = [
    ['Delivered so far', v.received_pct == null ? null : `${Math.round(v.received_pct)}% of what was ordered`],
    ['First delivery after', v.first_delivery_days == null ? null : `${one(v.first_delivery_days)} days`],
    ['Quotations sent', v.invited ? `${v.quoted} of ${v.invited} asked` : null],
    ['Quotations won', v.quoted ? String(v.won) : null],
    ['Usual price', v.above_lowest_pct == null ? null : v.above_lowest_pct < 0.5 ? 'The lowest' : `${Math.round(v.above_lowest_pct)}% above the lowest`],
  ];
  const known = facts.filter((f): f is [string, string] => f[1] !== null);
  const ready = Object.values(marks).every((m) => m > 0);
  return (
    <div className="bc-card st-stack">
      <div><h2 style={{ margin: 0 }}>{v.name}</h2><small>{[v.phone, v.contact_email].filter(Boolean).join(', ') || 'No contact details'}</small></div>
      {known.length ? <dl>{known.map(([k, x]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{x}</dd></div>)}</dl> : <p className="st-soft" style={{ margin: 0 }}>No orders or quotations to learn from yet.</p>}
      {v.rating != null && <dl>{(Object.keys(MARKS) as Mark[]).map((m) => <div key={m} style={{ display: 'contents' }}><dt>{MARKS[m]}</dt><dd>{one(v[m]!)} of 5</dd></div>)}</dl>}
      {error && <p className="bc-error" role="alert">{error}</p>}
      {canRate && (
        <form className="st-stack" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => rateVendor(orgId, v.id, { ...marks, note } as VendorMarks))) { setMarks({ quality: 0, timing: 0, price: 0, service: 0 }); setNote(''); }
        }}>
          <h3>Rate this vendor</h3>
          <div className="st-fields">{(Object.keys(MARKS) as Mark[]).map((m) => (
            <label key={m}><span className="bc-label">{MARKS[m]}</span>
              <select className="bc-input" value={marks[m]} onChange={(e) => setMarks({ ...marks, [m]: Number(e.target.value) })}><option value={0}>Choose…</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{WORDS[n]}</option>)}</select></label>
          ))}</div>
          <label><span className="bc-label">Note (optional)</span><input className="bc-input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div><button className="bc-btn" disabled={busy || !ready}>Save rating</button></div>
        </form>
      )}
      {ratings && ratings.length > 0 && (
        <div><h3>What the team said</h3>
          <ul className="st-list">{ratings.map((r) => (
            <li key={r.id}>
              <div className="st-line"><strong>{r.by_name ?? 'Someone who left'}, {one((r.quality + r.timing + r.price + r.service) / 4)} of 5</strong><small>{day(r.created_at)}</small></div>
              {r.note && <div>{r.note}</div>}
              {r.mine && <button className="st-link" disabled={busy} onClick={() => { if (window.confirm('Remove your rating?')) void run(() => deleteVendorRating(orgId, r.id)); }}>Remove</button>}
            </li>
          ))}</ul></div>
      )}
    </div>
  );
}
