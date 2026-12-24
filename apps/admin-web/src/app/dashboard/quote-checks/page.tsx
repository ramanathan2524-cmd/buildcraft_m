'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  deleteQuoteCheck, getRfq, listQuoteChecks, listRfqs, saveQuoteCheck,
  type QuoteCheck, type QuoteCheckInput, type QuoteCheckLine,
} from '@/lib/api';
import { useOrg } from '../OrgProvider';
import { money, numberOf, problem, useProjects } from '../studio';
import '../studio.css';

const DECISIONS = { open: 'Not decided', accepted: 'Accepted', rejected: 'Rejected' } as const;
interface LineText { description: string; unit: string; quantity: string; rate: string; amount: string }
interface Draft { title: string; vendorName: string; lines: LineText[]; taxPct: string; statedTotal: string; decision: QuoteCheck['decision']; note: string }
const emptyLine = (): LineText => ({ description: '', unit: '', quantity: '', rate: '', amount: '' });
const text = (n: number | null | undefined) => (n == null ? '' : String(n));
const lineText = (l: QuoteCheckLine): LineText => ({ description: l.description, unit: l.unit, quantity: text(l.quantity), rate: text(l.rate), amount: text(l.amount) });
const blank = (): Draft => ({ title: '', vendorName: '', lines: [emptyLine(), emptyLine(), emptyLine()], taxPct: '', statedTotal: '', decision: 'open', note: '' });
const draftOf = (c: QuoteCheck): Draft => ({ title: c.title, vendorName: c.vendor_name, lines: c.lines.map(lineText), taxPct: text(c.tax_pct), statedTotal: text(c.stated_total), decision: c.decision, note: c.note ?? '' });

/** Rows copied from Excel: item, unit, quantity, rate and, if there, amount. A heading row is skipped. */
function pastedLines(raw: string): LineText[] {
  return raw.split(/\r?\n/).map((r) => r.split('\t').map((c) => c.trim())).filter((c) => c.length >= 4 && c[0])
    .filter((c) => Number.isFinite(numberOf(c[2]) ?? NaN) && Number.isFinite(numberOf(c[3]) ?? NaN))
    .map(([description, unit, quantity, rate, amount]) => ({ description, unit: unit || 'nos', quantity: text(numberOf(quantity)), rate: text(numberOf(rate)), amount: amount && Number.isFinite(numberOf(amount)) ? text(numberOf(amount)) : '' }));
}

/** The checked input, or the message to show. */
function read(d: Draft): QuoteCheckInput | string {
  const lines: QuoteCheckLine[] = [];
  for (const [k, l] of d.lines.entries()) {
    if (!Object.values(l).some((x) => x.trim())) continue;
    const quantity = numberOf(l.quantity);
    const rate = numberOf(l.rate);
    const amount = numberOf(l.amount);
    if (!l.description.trim() || !l.unit.trim()) return `Line ${k + 1} needs an item and a unit.`;
    if (!quantity || !(quantity > 0) || rate == null || !(rate >= 0) || (amount != null && !(amount >= 0))) return `Line ${k + 1} needs a quantity and a rate in numbers.`;
    lines.push({ description: l.description.trim(), unit: l.unit.trim(), quantity, rate, amount });
  }
  if (!d.title.trim() || !d.vendorName.trim()) return 'Enter what the quotation is for and who sent it.';
  if (!lines.length) return 'Add at least one line.';
  const taxPct = numberOf(d.taxPct);
  const statedTotal = numberOf(d.statedTotal);
  if (Number.isNaN(taxPct) || Number.isNaN(statedTotal)) return 'GST and the total must be numbers.';
  return { title: d.title.trim(), vendorName: d.vendorName.trim(), lines, taxPct, statedTotal, decision: d.decision, note: d.note.trim() || null };
}

export default function QuoteChecksPage() {
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const canEdit = !permissions || permissions.includes('rfq:quote');
  const [error, setError] = useState<string | null>(null);
  const { projects, projectId, setProjectId } = useProjects(orgId, setError);
  const [checks, setChecks] = useState<QuoteCheck[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [quotes, setQuotes] = useState<{ key: string; label: string; draft: Draft }[]>([]);

  useEffect(() => {
    if (!orgId || !projectId) return;
    let live = true;
    setChecks(null);
    setDraft(null);
    setOpenId(null);
    setQuotes([]);
    listQuoteChecks(orgId, projectId).then((c) => { if (live) { setChecks(c); setOpenId(c[0]?.id ?? null); } }).catch((e) => live && setError(problem(e)));
    // Quotations already recorded against a quote request can be pulled in.
    listRfqs(orgId, projectId).then((all) => Promise.all(all.filter((r) => r.status === 'sent' || r.status === 'awarded').slice(0, 20).map((r) => getRfq(orgId, r.id)))).then((all) => {
      if (live) {
        setQuotes(all.flatMap((r) => r.quotations.filter((q) => q.status === 'submitted').map((q) => ({
          key: q.id, label: `${q.vendor_name}, ${r.rfq.title}`,
          draft: {
            ...blank(), title: r.rfq.title, vendorName: q.vendor_name,
            lines: r.lines.filter((l) => l.quotation_id === q.id).flatMap((l) => {
              const item = r.items.find((i) => i.id === l.rfq_item_id);
              return item ? [{ description: item.description, unit: item.unit, quantity: text(Number(item.quantity)), rate: text(Number(l.unit_price)), amount: '' }] : [];
            }),
          },
        }))));
      }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [orgId, projectId]);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }, []);

  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;
  const open = checks?.find((c) => c.id === openId) ?? null;
  const save = (d: Draft, was: QuoteCheck | null) => {
    const v = read(d);
    if (typeof v === 'string') { setError(v); return; }
    void run(async () => {
      const r = await saveQuoteCheck(orgId, projectId, v, was ?? undefined);
      setChecks(r.checks);
      setOpenId(r.id);
      setDraft(null);
    });
  };

  return (
    <section className="st">
      <div className="st-head">
        <div><h1>Quotation check</h1><p>Finds wrong sums, repeated items and prices above what you usually pay.</p></div>
        <label className="st-noprint"><span className="bc-label">Project</span>
          <select className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>{projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {projects?.length === 0 && <p className="bc-muted">Create a project first.</p>}
      {draft ? (
        <Editor draft={draft} busy={busy} quotes={openId ? [] : quotes} onChange={setDraft} onCancel={() => { setDraft(null); setError(null); setOpenId(openId ?? checks?.[0]?.id ?? null); }} onSave={() => save(draft, open)} />
      ) : checks && (
        <>
          {canEdit && <p className="st-noprint"><button className="bc-btn" onClick={() => { setOpenId(null); setDraft(blank()); }}>Check a quotation</button></p>}
          {checks.length === 0 && <p className="st-soft">No quotations checked yet. You can type one in, paste it from Excel, or use one from Quote requests.</p>}
          {checks.length > 0 && (
            <div className="st-split">
              {open && <Result check={open} canEdit={canEdit} busy={busy} onEdit={() => setDraft(draftOf(open))}
                onDecide={(decision) => save({ ...draftOf(open), decision }, open)}
                onDelete={() => { if (window.confirm(`Delete the check of "${open.title}"? This cannot be undone.`)) void run(async () => { const c = await deleteQuoteCheck(orgId, open.id); setChecks(c); setOpenId(c[0]?.id ?? null); }); }} />}
              <div className="st-pick st-noprint">
                {checks.map((c) => (
                  <button key={c.id} aria-current={c.id === openId} onClick={() => setOpenId(c.id)}>
                    <span><strong>{c.title}</strong><small>{c.vendor_name}, {money(c.result.total)}</small></span>
                    <span className={`st-tag ${c.result.findings.length ? 'ok' : 'good'}`}>{c.result.findings.length ? `${c.result.findings.length} to ask` : 'Clean'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Result({ check, canEdit, busy, onEdit, onDecide, onDelete }: {
  check: QuoteCheck; canEdit: boolean; busy: boolean; onEdit: () => void; onDecide: (d: QuoteCheck['decision']) => void; onDelete: () => void;
}) {
  const { findings, subtotal, tax, total, compared, saving } = check.result;
  return (
    <div className="bc-card st-stack">
      <div className="st-line"><div><h2 style={{ margin: 0 }}>{check.title}</h2><small>{check.vendor_name}</small></div><span className="st-tag">{DECISIONS[check.decision]}</span></div>
      <div>
        <h3>{findings.length ? `${findings.length} thing${findings.length === 1 ? '' : 's'} to ask about` : 'Nothing wrong found'}</h3>
        {saving > 0 && <p style={{ margin: '6px 0 0' }}>At your usual prices this would cost {money(saving)} less before GST.</p>}
        <ul className="st-list">{findings.map((f, k) => (
          <li key={k}><strong>{f.line === null ? 'Whole quotation' : `Line ${f.line + 1}, ${check.lines[f.line].description}`}</strong><br />{f.text}</li>
        ))}</ul>
        <small>{compared} of {check.lines.length} lines could be compared with your past orders and other quotations.{compared === 0 && ' This gets better as you record orders with the same item names.'}</small>
      </div>
      <div className="st-scroll">
        <table className="st-table">
          <thead><tr><th>Item</th><th className="num">Quantity</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {check.lines.map((l, k) => <tr key={k}><td>{l.description}</td><td className="num">{l.quantity.toLocaleString('en-IN')} {l.unit}</td><td className="num">{money(l.rate)}</td><td className="num">{money(l.amount ?? Math.round(l.quantity * l.rate * 100) / 100)}</td></tr>)}
            <tr><td colSpan={3}>Before GST</td><td className="num">{money(subtotal)}</td></tr>
            {tax > 0 && <tr><td colSpan={3}>GST {check.tax_pct}%</td><td className="num">{money(tax)}</td></tr>}
            <tr><td colSpan={3}><strong>Total</strong></td><td className="num"><strong>{money(total)}</strong></td></tr>
          </tbody>
        </table>
      </div>
      {check.note && <p style={{ margin: 0 }}>{check.note}</p>}
      {canEdit && (
        <div className="st-row st-noprint">
          {check.decision !== 'accepted' && <button className="bc-btn" disabled={busy} onClick={() => onDecide('accepted')}>Accept</button>}
          {check.decision !== 'rejected' && <button className="bc-btn st-plain" disabled={busy} onClick={() => onDecide('rejected')}>Reject</button>}
          <button className="bc-btn st-plain" disabled={busy} onClick={onEdit}>Edit</button>
          <button className="bc-btn st-plain" onClick={() => window.print()}>Print</button>
          <button className="bc-btn st-danger" disabled={busy} onClick={onDelete}>Delete</button>
        </div>
      )}
    </div>
  );
}

function Editor({ draft: d, busy, quotes, onChange, onSave, onCancel }: {
  draft: Draft; busy: boolean; quotes: { key: string; label: string; draft: Draft }[]; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...d, ...patch });
  const setLine = (k: number, patch: Partial<LineText>) => set({ lines: d.lines.map((l, j) => (j === k ? { ...l, ...patch } : l)) });
  const paste = (e: React.ClipboardEvent) => {
    const rows = pastedLines(e.clipboardData.getData('text/plain'));
    if (!rows.length) return;
    e.preventDefault();
    set({ lines: [...d.lines.filter((l) => Object.values(l).some((x) => x.trim())), ...rows].slice(0, 300) });
  };
  return (
    <form className="bc-card st-stack" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      {quotes.length > 0 && (
        <label><span className="bc-label">Use a quotation you already have</span>
          <select className="bc-input" value="" onChange={(e) => { const q = quotes.find((x) => x.key === e.target.value); if (q) onChange(q.draft); }}>
            <option value="">Choose…</option>{quotes.map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}
          </select></label>
      )}
      <div className="st-fields">
        <label><span className="bc-label">What is it for?</span><input className="bc-input" required maxLength={160} value={d.title} placeholder="Cement and steel" onChange={(e) => set({ title: e.target.value })} /></label>
        <label><span className="bc-label">Who sent it?</span><input className="bc-input" required maxLength={160} value={d.vendorName} onChange={(e) => set({ vendorName: e.target.value })} /></label>
      </div>
      <div className="st-scroll" onPaste={paste}>
        <p className="st-soft" style={{ margin: '0 0 6px' }}>You can paste rows from Excel here: item, unit, quantity, rate, amount.</p>
        <table className="st-table" style={{ minWidth: 640 }}>
          <thead><tr><th style={{ width: '38%' }}>Item</th><th>Unit</th><th>Quantity</th><th>Rate (₹)</th><th>Amount (₹), if given</th><th /></tr></thead>
          <tbody>{d.lines.map((l, k) => (
            <tr key={k}>
              {(['description', 'unit', 'quantity', 'rate', 'amount'] as const).map((f) => (
                <td key={f}><input className="bc-input" aria-label={`Line ${k + 1} ${f === 'description' ? 'item' : f}`} maxLength={f === 'description' ? 300 : 30} inputMode={f === 'description' || f === 'unit' ? undefined : 'decimal'}
                  value={l[f]} placeholder={f === 'unit' ? 'bag' : undefined} onChange={(e) => setLine(k, { [f]: e.target.value })} /></td>
              ))}
              <td><button type="button" className="st-x" aria-label={`Remove line ${k + 1}`} onClick={() => set({ lines: d.lines.filter((_, j) => j !== k) })}>×</button></td>
            </tr>
          ))}</tbody>
        </table>
        <button type="button" className="st-link" style={{ marginTop: 10 }} onClick={() => set({ lines: [...d.lines, emptyLine()] })}>Add a line</button>
      </div>
      <div className="st-fields">
        <label><span className="bc-label">GST %, if stated</span><input className="bc-input" inputMode="decimal" value={d.taxPct} onChange={(e) => set({ taxPct: e.target.value })} /></label>
        <label><span className="bc-label">Total written on it (₹)</span><input className="bc-input" inputMode="decimal" value={d.statedTotal} onChange={(e) => set({ statedTotal: e.target.value })} /></label>
        <label><span className="bc-label">Note</span><input className="bc-input" maxLength={2000} value={d.note} onChange={(e) => set({ note: e.target.value })} /></label>
      </div>
      <div className="st-row"><button className="bc-btn" disabled={busy}>Check it</button><button type="button" className="bc-btn st-plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
