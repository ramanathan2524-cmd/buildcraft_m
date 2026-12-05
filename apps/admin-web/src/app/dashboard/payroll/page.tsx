'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  approvePayrollRun,
  createPayrollRun,
  exportPayrollRun,
  getPayrollRun,
  listMembers,
  listPayrollRuns,
  listWageRates,
  regeneratePayrollRun,
  upsertWageRate,
  type Member,
  type PayrollLine,
  type PayrollRun,
  type WageRate,
} from '@/lib/api';

function fmtMoney(n: string | number) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function PayrollPage() {
  const { activeOrg } = useOrg();
  const [members, setMembers] = useState<Member[]>([]);
  const [rates, setRates] = useState<WageRate[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // wage-rate editor
  const [rateUser, setRateUser] = useState('');
  const [hourly, setHourly] = useState('');
  const [otMult, setOtMult] = useState('1.5');
  const [stdHours, setStdHours] = useState('8');

  // run form
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');

  // detail
  const [openId, setOpenId] = useState<string | null>(null);
  const [lines, setLines] = useState<PayrollLine[]>([]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [m, r, runList] = await Promise.all([
        listMembers(activeOrg.id),
        listWageRates(activeOrg.id),
        listPayrollRuns(activeOrg.id),
      ]);
      setMembers(m); setRates(r); setRuns(runList); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  const nameOf = (userId: string) => members.find((m) => m.user_id === userId)?.display_name ?? userId;

  async function openDetail(id: string) {
    if (!activeOrg) return;
    if (openId === id) { setOpenId(null); return; }
    try { const d = await getPayrollRun(activeOrg.id, id); setLines(d.lines); setOpenId(id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load run'); }
  }

  async function doExport(id: string) {
    if (!activeOrg) return;
    setBusy(true);
    try {
      const { filename, csv } = await exportPayrollRun(activeOrg.id, id);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Export failed'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Payroll</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Set per-worker wage terms, then generate a pay-period run that aggregates closed attendance into regular &amp;
        overtime hours and gross pay. Approve to freeze, then export to CSV. Wage data is Owner-only.
      </p>

      {error && <p className="bc-error">{error}</p>}

      {/* Wage rates */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Wage rates</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Worker
            <select className="bc-input" value={rateUser} onChange={(e) => setRateUser(e.target.value)} disabled={busy}>
              <option value="">—</option>
              {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name ?? m.email ?? m.user_id}</option>)}
            </select>
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Hourly rate
            <input className="bc-input" type="number" style={{ width: 120 }} value={hourly} onChange={(e) => setHourly(e.target.value)} disabled={busy} />
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>OT ×
            <input className="bc-input" type="number" step="0.1" style={{ width: 80 }} value={otMult} onChange={(e) => setOtMult(e.target.value)} disabled={busy} />
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Std hrs/day
            <input className="bc-input" type="number" step="0.5" style={{ width: 90 }} value={stdHours} onChange={(e) => setStdHours(e.target.value)} disabled={busy} />
          </label>
          <button className="bc-btn" disabled={busy || !rateUser || !hourly} onClick={() => run(async () => {
            await upsertWageRate(activeOrg.id, rateUser, {
              hourlyRate: Number(hourly),
              overtimeMultiplier: otMult ? Number(otMult) : undefined,
              standardDailyHours: stdHours ? Number(stdHours) : undefined,
            });
            setRateUser(''); setHourly('');
          })}>Save rate</button>
        </div>
        {rates.length > 0 && (
          <div style={{ marginTop: 10, fontSize: 13, display: 'grid', gap: 2 }}>
            {rates.map((r) => (
              <div key={r.id} className="bc-muted">
                {nameOf(r.user_id)}: {fmtMoney(r.hourly_rate)}/hr · OT ×{Number(r.overtime_multiplier)} · {Number(r.standard_daily_hours)} hrs/day
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Generate a run */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Generate a pay run</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Period start
            <input className="bc-input" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} disabled={busy} />
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Period end
            <input className="bc-input" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} disabled={busy} />
          </label>
          <button className="bc-btn" disabled={busy || !periodStart || !periodEnd} onClick={() => run(async () => {
            await createPayrollRun(activeOrg.id, { periodStart, periodEnd });
            setPeriodStart(''); setPeriodEnd('');
          })}>Generate</button>
        </div>
      </div>

      {/* Runs */}
      <div style={{ display: 'grid', gap: 12 }}>
        {runs.length === 0 && <p className="bc-muted">No payroll runs yet.</p>}
        {runs.map((r) => (
          <div key={r.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700 }}>
                  {r.code} · {r.period_start.slice(0, 10)} → {r.period_end.slice(0, 10)}{' '}
                  <span className="bc-chip" style={{ background: r.status === 'approved' ? '#1f7a4d' : '#8a6d1f', color: '#fff' }}>{r.status}</span>
                </div>
                <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {r.worker_count} worker(s) · {Number(r.total_regular_hours)} reg + {Number(r.total_overtime_hours)} OT hrs · {Number(r.total_leave_days)} leave day(s) · gross {fmtMoney(r.total_gross)}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'end' }}>
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void openDetail(r.id)}>{openId === r.id ? 'Hide' : 'Lines'}</button>
                {r.status === 'draft' && <>
                  <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => regeneratePayrollRun(activeOrg.id, r.id, r.version))}>Regenerate</button>
                  <button className="bc-btn" disabled={busy} onClick={() => run(() => approvePayrollRun(activeOrg.id, r.id, r.version))}>Approve</button>
                </>}
                {r.status === 'approved' && <button className="bc-btn" disabled={busy} onClick={() => void doExport(r.id)}>Export CSV</button>}
              </div>
            </div>

            {openId === r.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                      <th style={{ padding: '6px 8px' }}>Worker</th><th style={{ padding: '6px 8px' }}>Days</th>
                      <th style={{ padding: '6px 8px' }}>Regular</th><th style={{ padding: '6px 8px' }}>OT</th>
                      <th style={{ padding: '6px 8px' }}>Leave</th><th style={{ padding: '6px 8px' }}>Leave pay</th>
                      <th style={{ padding: '6px 8px' }}>Rate</th><th style={{ padding: '6px 8px' }}>Gross</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0
                      ? <tr><td colSpan={8} className="bc-muted" style={{ padding: 8 }}>No lines — no closed attendance or approved paid leave in this period.</td></tr>
                      : lines.map((l) => (
                        <tr key={l.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                          <td style={{ padding: '6px 8px' }}>{nameOf(l.user_id)}{!l.has_rate && <span className="bc-chip" style={{ marginLeft: 6, background: '#b23b3b', color: '#fff' }}>no rate</span>}</td>
                          <td style={{ padding: '6px 8px' }}>{l.days_worked}</td>
                          <td style={{ padding: '6px 8px' }}>{Number(l.regular_hours)}</td>
                          <td style={{ padding: '6px 8px' }}>{Number(l.overtime_hours)}</td>
                          <td style={{ padding: '6px 8px' }}>{Number(l.leave_days)}</td>
                          <td style={{ padding: '6px 8px' }}>{fmtMoney(l.leave_pay)}</td>
                          <td style={{ padding: '6px 8px' }}>{fmtMoney(l.hourly_rate)}</td>
                          <td style={{ padding: '6px 8px' }}>{fmtMoney(l.gross_pay)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
