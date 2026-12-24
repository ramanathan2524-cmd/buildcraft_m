'use client';

import { useEffect, useState } from 'react';
import {
  addInvestment, addInvestmentEntry, deleteInvestment, deleteInvestmentEntry, deleteInvestor, listInvestors, listProjects, saveInvestment, saveInvestor,
  type Investment, type Investor, type Project,
} from '@/lib/api';
import { day, rupees } from '../land/format';
import { useOrg } from '../OrgProvider';
import { money, numberOf, problem, today } from '../studio';
import '../studio.css';

type Run = (work: () => Promise<Investor[]>) => Promise<boolean>;
const sum = (all: Investment[], f: 'committed' | 'paid_in' | 'paid_out') => all.reduce((s, i) => s + i[f], 0);

export default function InvestorsPage() {
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const canEdit = !permissions || permissions.includes('investor:manage');
  const [investors, setInvestors] = useState<Investor[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<'new' | 'edit' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    let live = true;
    setInvestors(null);
    listInvestors(orgId).then((v) => { if (live) { setInvestors(v); setOpenId(v[0]?.id ?? null); } }).catch((e) => live && setError(problem(e)));
    listProjects(orgId).then((p) => live && setProjects(p)).catch(() => undefined);
    return () => { live = false; };
  }, [orgId]);

  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;
  const run: Run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      const added = next.find((n) => !investors?.some((i) => i.id === n.id));
      setInvestors(next);
      if (added) setOpenId(added.id); else if (!next.some((n) => n.id === openId)) setOpenId(next[0]?.id ?? null);
      return true;
    } catch (e) { setError(problem(e)); return false; } finally { setBusy(false); }
  };
  const all = investors?.flatMap((i) => i.investments) ?? [];
  const open = investors?.find((i) => i.id === openId);

  return (
    <section className="st">
      <div className="st-head">
        <div><h1>Investors</h1><p>Who has put money into which project, and what they have been paid back.</p></div>
        {canEdit && !form && <button className="bc-btn" onClick={() => setForm('new')}>Add investor</button>}
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {!investors && !error && <p className="bc-muted">Loading…</p>}
      {form && <InvestorForm key={form} was={form === 'edit' ? open : undefined} busy={busy} onCancel={() => setForm(null)}
        onSave={async (v) => { if (await run(() => saveInvestor(orgId, v, form === 'edit' ? open : undefined))) setForm(null); }} />}
      {investors?.length === 0 && !form && <p className="st-soft">No investors yet. Only people with investor access can see this page.</p>}
      {all.length > 0 && (
        <div className="st-band">
          <div><strong>{rupees(sum(all, 'committed'))}</strong><span>Promised</span></div>
          <div><strong>{rupees(sum(all, 'paid_in'))}</strong><span>Received from investors</span></div>
          <div><strong>{rupees(all.reduce((s, i) => s + Math.max(0, i.committed - i.paid_in), 0))}</strong><span>Still to come in</span></div>
          <div><strong>{rupees(sum(all, 'paid_out'))}</strong><span>Paid back to investors</span></div>
        </div>
      )}
      {investors && investors.length > 0 && (
        <div>
          <div className="st-tabs" role="tablist" aria-label="Investors">{investors.map((i) => <button key={i.id} role="tab" aria-selected={i.id === openId} onClick={() => { setOpenId(i.id); setForm(null); }}>{i.name}</button>)}</div>
          {open && (
            <div className="st-stack">
              <div className="st-line">
                <div><h2 style={{ margin: 0 }}>{open.name}</h2><small>{[open.phone, open.email, open.note].filter(Boolean).join(', ') || 'No contact details'}</small></div>
                {canEdit && <span className="st-row"><button className="bc-btn st-plain" onClick={() => setForm('edit')}>Edit</button>
                  <button className="bc-btn st-danger" disabled={busy} onClick={() => { if (window.confirm(`Delete ${open.name}? This cannot be undone.`)) void run(() => deleteInvestor(orgId, open.id)); }}>Delete</button></span>}
              </div>
              {open.investments.length === 0 && <p className="st-soft">Not in any project yet.</p>}
              {open.investments.map((i) => <InvestmentCard key={`${i.id}:${i.version}`} orgId={orgId} investment={i} canEdit={canEdit} busy={busy} run={run} />)}
              {canEdit && <AddToProject key={`${open.id}:${open.investments.length}`} projects={projects.filter((p) => !open.investments.some((i) => i.project_id === p.id))} busy={busy}
                onAdd={(v) => void run(() => addInvestment(orgId, open.id, v))} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function InvestorForm({ was, busy, onSave, onCancel }: { was?: Investor; busy: boolean; onSave: (v: { name: string; phone: string; email: string; note: string }) => void; onCancel: () => void }) {
  const [v, setV] = useState({ name: was?.name ?? '', phone: was?.phone ?? '', email: was?.email ?? '', note: was?.note ?? '' });
  return (
    <form className="bc-card st-fields" style={{ marginBottom: 18 }} onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <label><span className="bc-label">Name</span><input className="bc-input" autoFocus required maxLength={160} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label><span className="bc-label">Phone</span><input className="bc-input" type="tel" maxLength={40} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></label>
      <label><span className="bc-label">Email</span><input className="bc-input" type="email" maxLength={200} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      <label className="st-wide"><span className="bc-label">Note</span><input className="bc-input" maxLength={2000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></label>
      <div className="st-row st-wide"><button className="bc-btn" disabled={busy || !v.name.trim()}>Save investor</button><button type="button" className="bc-btn st-plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function AddToProject({ projects, busy, onAdd }: { projects: Project[]; busy: boolean; onAdd: (v: { projectId: string; committed: number; sharePct: number | null }) => void }) {
  const [projectId, setProjectId] = useState('');
  const [committed, setCommitted] = useState('');
  const [share, setShare] = useState('');
  if (!projects.length) return null;
  const amount = numberOf(committed);
  const pct = numberOf(share);
  return (
    <form className="st-row" onSubmit={(e) => { e.preventDefault(); if (amount) onAdd({ projectId, committed: amount, sharePct: pct }); }}>
      <label><span className="bc-label">Add to project</span><select className="bc-input" required value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Choose…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label><span className="bc-label">Amount promised (₹)</span><input className="bc-input" inputMode="decimal" value={committed} onChange={(e) => setCommitted(e.target.value)} /></label>
      <label><span className="bc-label">Share of project %, if any</span><input className="bc-input" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} /></label>
      <button className="bc-btn" disabled={busy || !projectId || !amount || Number.isNaN(pct)}>Add</button>
    </form>
  );
}

function InvestmentCard({ orgId, investment: i, canEdit, busy, run }: { orgId: string; investment: Investment; canEdit: boolean; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [committed, setCommitted] = useState(String(i.committed));
  const [share, setShare] = useState(i.share_pct == null ? '' : String(i.share_pct));
  const [kind, setKind] = useState<'paid_in' | 'paid_out'>('paid_in');
  const [amount, setAmount] = useState('');
  const [onDate, setOnDate] = useState(today);
  const [note, setNote] = useState('');
  const left = i.committed - i.paid_in;
  return (
    <div className="bc-card st-stack">
      <div className="st-line">
        <div><h3>{i.project_name}</h3><small>{i.share_pct == null ? 'No share recorded' : `${i.share_pct}% share`}</small></div>
        <div style={{ textAlign: 'right' }}><strong>{money(i.paid_in)} of {money(i.committed)}</strong><br />
          <small>{left > 0 ? `${money(left)} still to come` : 'Fully paid in'}{i.paid_out > 0 && `, ${money(i.paid_out)} paid back`}</small></div>
      </div>
      {i.entries.length > 0 && (
        <ul className="st-list">{i.entries.map((e) => (
          <li key={e.id} className="st-line"><span>{e.kind === 'paid_in' ? 'Received' : 'Paid back'} {money(e.amount)}{e.note && <small style={{ display: 'block' }}>{e.note}</small>}</span>
            <span style={{ whiteSpace: 'nowrap' }}><small>{day(e.on_date)}</small>
              {canEdit && <button className="st-x" aria-label={`Delete payment of ${money(e.amount)}`} disabled={busy} onClick={() => { if (window.confirm(`Delete this payment of ${money(e.amount)}? This cannot be undone.`)) void run(() => deleteInvestmentEntry(orgId, e.id)); }}>×</button>}</span></li>
        ))}</ul>
      )}
      {canEdit && !editing && (
        <form className="st-row" onSubmit={async (e) => {
          e.preventDefault();
          const n = numberOf(amount);
          if (n && await run(() => addInvestmentEntry(orgId, i.id, { kind, amount: n, onDate, note }))) { setAmount(''); setNote(''); }
        }}>
          <label><span className="bc-label">Record a payment</span><select className="bc-input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="paid_in">Received from investor</option><option value="paid_out">Paid back to investor</option></select></label>
          <label><span className="bc-label">Amount (₹)</span><input className="bc-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label><span className="bc-label">Date</span><input className="bc-input" type="date" required value={onDate} onChange={(e) => setOnDate(e.target.value)} /></label>
          <label><span className="bc-label">Note</span><input className="bc-input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className="bc-btn" disabled={busy || !numberOf(amount)}>Save payment</button>
        </form>
      )}
      {canEdit && (editing ? (
        <form className="st-row" onSubmit={async (e) => { e.preventDefault(); const n = numberOf(committed); if (n && await run(() => saveInvestment(orgId, i, { committed: n, sharePct: numberOf(share) }))) setEditing(false); }}>
          <label><span className="bc-label">Amount promised (₹)</span><input className="bc-input" inputMode="decimal" value={committed} onChange={(e) => setCommitted(e.target.value)} /></label>
          <label><span className="bc-label">Share %</span><input className="bc-input" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} /></label>
          <button className="bc-btn" disabled={busy || !numberOf(committed) || Number.isNaN(numberOf(share))}>Save</button><button type="button" className="bc-btn st-plain" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : (
        <div className="st-row"><button className="st-link" onClick={() => setEditing(true)}>Change amount or share</button>
          {i.entries.length === 0 && <button className="st-link" disabled={busy} onClick={() => { if (window.confirm(`Remove this investor from ${i.project_name}?`)) void run(() => deleteInvestment(orgId, i.id)); }}>Remove from project</button>}</div>
      ))}
    </div>
  );
}
