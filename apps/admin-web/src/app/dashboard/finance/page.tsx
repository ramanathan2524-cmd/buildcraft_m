'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createCostCode,
  createExpense,
  expenseAction,
  getBudgetHealth,
  getBudgetVsActual,
  listCostCodes,
  listExpenses,
  listProjects,
  reverseExpense,
  setBudgetLine,
  type BudgetHealth,
  type BudgetStatus,
  type BudgetVsActual,
  type CostCode,
  type Expense,
  type Project,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;
const STATUS_COLOR: Record<BudgetStatus, string> = { over: '#b23b3b', near: '#8a6d1f', under: '#1f7a4d', no_budget: '#666' };
const STATUS_LABEL: Record<BudgetStatus, string> = { over: 'over', near: 'near', under: 'under', no_budget: 'no budget' };

export default function FinancePage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [costCodes, setCostCodes] = useState<CostCode[]>([]);
  const [bva, setBva] = useState<BudgetVsActual[]>([]);
  const [health, setHealth] = useState<BudgetHealth | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [error, setError] = useState<string | null>(null);

  // new cost code
  const [ccCode, setCcCode] = useState('');
  const [ccName, setCcName] = useState('');
  // new expense
  const [expCc, setExpCc] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmt, setExpAmt] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
    listCostCodes(activeOrg.id).then((c) => { setCostCodes(c); setExpCc((v) => v || c[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [b, e, hh] = await Promise.all([
        getBudgetVsActual(activeOrg.id, projectId),
        listExpenses(activeOrg.id, projectId),
        getBudgetHealth(activeOrg.id, projectId),
      ]);
      setBva(b); setExpenses(e); setHealth(hh);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  async function refreshCostCodes() {
    if (!activeOrg) return;
    const c = await listCostCodes(activeOrg.id);
    setCostCodes(c);
    setExpCc((v) => v || c[0]?.id || '');
  }

  async function addCostCode(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !ccCode.trim() || !ccName.trim()) return;
    try {
      await createCostCode(activeOrg.id, { code: ccCode.trim(), name: ccName.trim() });
      setCcCode(''); setCcName('');
      await refreshCostCodes(); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs finance:manage)'); }
  }

  async function saveBudget(row: BudgetVsActual) {
    if (!activeOrg || !projectId) return;
    const v = window.prompt(`Budget for ${row.code} — ${row.name}`, String(Number(row.budget)));
    if (v === null) return;
    try {
      await setBudgetLine(activeOrg.id, { projectId, costCodeId: row.cost_code_id, amount: Number(v) || 0 });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs finance:manage)'); }
  }

  async function addExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !expCc || !expDesc.trim() || !(Number(expAmt) > 0)) return;
    try {
      await createExpense(activeOrg.id, { projectId, costCodeId: expCc, description: expDesc.trim(), amount: Number(expAmt) });
      setExpDesc(''); setExpAmt('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs expense:create + project membership)'); }
  }

  async function act(exp: Expense, action: 'submit' | 'approve' | 'reject') {
    if (!activeOrg) return;
    let body: { rejectReason?: string } | undefined;
    if (action === 'reject') {
      const r = window.prompt('Reason for rejection?');
      if (r === null) return;
      body = { rejectReason: r };
    }
    try { await expenseAction(activeOrg.id, exp.id, action, exp.version, body); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  async function reverse(exp: Expense) {
    if (!activeOrg) return;
    if (!window.confirm(`Reverse ${exp.number}? This posts a linked negative entry.`)) return;
    try { await reverseExpense(activeOrg.id, exp.id); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs finance:manage)'); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const totalBudget = bva.reduce((s, r) => s + Number(r.budget), 0);
  const totalActual = bva.reduce((s, r) => s + Number(r.actual), 0);

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Finance</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="fp">Project</label>
        <select id="fp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <form onSubmit={addCostCode} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="cc">Cost code</label><input id="cc" className="bc-input" style={{ width: 140 }} value={ccCode} onChange={(e) => setCcCode(e.target.value)} placeholder="CC-100" /></div>
        <div style={{ flex: 1 }}><label className="bc-label" htmlFor="cn">Name</label><input id="cn" className="bc-input" value={ccName} onChange={(e) => setCcName(e.target.value)} placeholder="Concrete works" /></div>
        <button className="bc-btn" disabled={!ccCode.trim() || !ccName.trim()}>Add cost code</button>
      </form>

      <h2 style={{ fontSize: 16 }}>Budget vs actual</h2>
      <div className="bc-card" style={{ marginBottom: 16, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th style={{ padding: '6px 8px' }}>Code</th>
              <th style={{ padding: '6px 8px' }}>Name</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Budget</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Actual</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Variance</th>
              <th style={{ padding: '6px 8px' }}>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {bva.length === 0 ? (
              <tr><td colSpan={7} className="bc-muted" style={{ padding: 8 }}>No cost codes yet.</td></tr>
            ) : bva.map((r) => {
              const variance = Number(r.budget) - Number(r.actual);
              const over = variance < 0;
              const hl = health?.lines.find((l) => l.costCodeId === r.cost_code_id);
              return (
                <tr key={r.cost_code_id} style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                  <td style={{ padding: '6px 8px' }}><strong>{r.code}</strong></td>
                  <td style={{ padding: '6px 8px' }}>{r.name}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>{inr(r.budget)}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>{inr(r.actual)}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right', color: over ? 'var(--bc-danger, #c0392b)' : 'inherit' }}>{over ? '-' : ''}{inr(Math.abs(variance))}</td>
                  <td style={{ padding: '6px 8px' }}>
                    {hl && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="bc-chip" style={{ background: STATUS_COLOR[hl.status], color: '#fff' }}>{STATUS_LABEL[hl.status]}</span>
                        {hl.utilizationPct != null && <span className="bc-muted" style={{ fontSize: 12 }}>{hl.utilizationPct}%</span>}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}><button className="bc-btn" onClick={() => saveBudget(r)}>Set budget</button></td>
                </tr>
              );
            })}
          </tbody>
          {bva.length > 0 && (
            <tfoot>
              <tr style={{ borderTop: '2px solid rgba(0,0,0,0.15)', fontWeight: 600 }}>
                <td style={{ padding: '6px 8px' }} colSpan={2}>Total</td>
                <td style={{ padding: '6px 8px', textAlign: 'right' }}>{inr(totalBudget)}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right' }}>{inr(totalActual)}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right' }}>{totalBudget - totalActual < 0 ? '-' : ''}{inr(Math.abs(totalBudget - totalActual))}</td>
                <td style={{ padding: '6px 8px' }}>
                  {health && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span className="bc-chip" style={{ background: STATUS_COLOR[health.summary.status], color: '#fff' }}>{STATUS_LABEL[health.summary.status]}</span>
                      {health.summary.utilizationPct != null && <span className="bc-muted" style={{ fontSize: 12 }}>{health.summary.utilizationPct}%</span>}
                    </span>
                  )}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {health && (health.summary.overCount > 0 || health.summary.nearCount > 0) && (
          <p className="bc-muted" style={{ fontSize: 13, margin: '8px 8px 0' }}>
            {health.summary.overCount} cost code(s) over budget, {health.summary.nearCount} near the {health.nearThresholdPct}% threshold.
          </p>
        )}
      </div>

      <form onSubmit={addExpense} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div><label className="bc-label" htmlFor="ec">Cost code</label>
          <select id="ec" className="bc-input" value={expCc} onChange={(e) => setExpCc(e.target.value)}>
            {costCodes.length === 0 && <option value="">No cost codes</option>}
            {costCodes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}><label className="bc-label" htmlFor="ed">Description</label><input id="ed" className="bc-input" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} /></div>
        <div><label className="bc-label" htmlFor="ea">Amount ₹</label><input id="ea" className="bc-input" style={{ width: 120 }} value={expAmt} onChange={(e) => setExpAmt(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={!expCc || !expDesc.trim() || !(Number(expAmt) > 0)}>Add expense</button>
      </form>

      <h2 style={{ fontSize: 16 }}>Expenses</h2>
      <div style={{ display: 'grid', gap: 10 }}>
        {expenses.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No expenses.</p></div> : expenses.map((exp) => {
          const negative = Number(exp.amount) < 0;
          return (
            <div key={exp.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <strong>{exp.number}</strong> · {exp.description}
                <div className="bc-muted" style={{ fontSize: 13 }}>{negative ? '−' : ''}{inr(Math.abs(Number(exp.amount)))}{exp.reverses_id ? ' · reversal' : ''}</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                <span className="bc-chip">{exp.status}</span>
                {exp.status === 'draft' && <button className="bc-btn" onClick={() => act(exp, 'submit')}>Submit</button>}
                {exp.status === 'submitted' && <button className="bc-btn" onClick={() => act(exp, 'approve')}>Approve</button>}
                {exp.status === 'submitted' && <button className="bc-btn" onClick={() => act(exp, 'reject')}>Reject</button>}
                {exp.status === 'approved' && !exp.reverses_id && <button className="bc-btn" onClick={() => reverse(exp)}>Reverse</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
