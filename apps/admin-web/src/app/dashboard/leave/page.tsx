'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  approveLeaveRequest,
  cancelLeaveRequest,
  createHoliday,
  createLeaveRequest,
  createLeaveType,
  deleteHoliday,
  listHolidays,
  listLeaveRequests,
  listLeaveTypes,
  listMembers,
  listMyLeave,
  myLeaveBalance,
  rejectLeaveRequest,
  type Holiday,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveType,
  type Member,
} from '@/lib/api';

const STATUS_COLOR: Record<string, string> = {
  pending: '#8a6d1f', approved: '#1f7a4d', rejected: '#b23b3b', cancelled: 'rgba(0,0,0,0.3)',
};

export default function LeavePage() {
  const { activeOrg } = useOrg();
  const [members, setMembers] = useState<Member[]>([]);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [mine, setMine] = useState<LeaveRequest[]>([]);
  const [balance, setBalance] = useState<LeaveBalance[]>([]);
  const [all, setAll] = useState<LeaveRequest[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // request form
  const [typeId, setTypeId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState('');

  // new type form
  const [tCode, setTCode] = useState('');
  const [tName, setTName] = useState('');
  const [tQuota, setTQuota] = useState('');
  const [tAccrual, setTAccrual] = useState<'annual' | 'monthly'>('annual');
  const [tCarry, setTCarry] = useState('');

  // new holiday form
  const [hDate, setHDate] = useState('');
  const [hName, setHName] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    const results = await Promise.allSettled([
      listLeaveTypes(activeOrg.id),
      listMyLeave(activeOrg.id),
      myLeaveBalance(activeOrg.id),
      listLeaveRequests(activeOrg.id, { status: 'pending' }),
      listMembers(activeOrg.id),
      listHolidays(activeOrg.id, new Date().getUTCFullYear()),
    ]);
    if (results[0].status === 'fulfilled') setTypes(results[0].value);
    if (results[1].status === 'fulfilled') setMine(results[1].value);
    if (results[2].status === 'fulfilled') setBalance(results[2].value);
    if (results[3].status === 'fulfilled') setAll(results[3].value); // may 403 for non-managers
    if (results[4].status === 'fulfilled') setMembers(results[4].value);
    if (results[5].status === 'fulfilled') setHolidays(results[5].value);
    setError(null);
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
  const activeTypes = types.filter((t) => t.active);

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Leave</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Request time off against the organization&apos;s leave types; a manager approves or rejects. Working days
        exclude weekends and the public holidays below. Balances are quota minus approved days this year.
      </p>
      {error && <p className="bc-error">{error}</p>}

      {/* My balance */}
      {balance.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>My balance ({new Date().getUTCFullYear()})</div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {balance.map((b) => (
              <div key={b.leave_type_id} className="bc-muted" style={{ fontSize: 13 }}>
                <b>{b.name}</b>: {b.remaining} left · {b.used} used · {b.accrued} accrued of {b.quota}/yr{b.carried_in > 0 ? ` · +${b.carried_in} carried` : ''}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Request leave */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Request leave</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>Type
            <select className="bc-input" value={typeId} onChange={(e) => setTypeId(e.target.value)} disabled={busy}>
              <option value="">—</option>
              {activeTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>From
            <input className="bc-input" type="date" value={start} onChange={(e) => setStart(e.target.value)} disabled={busy} />
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>To
            <input className="bc-input" type="date" value={half ? start : end} onChange={(e) => setEnd(e.target.value)} disabled={busy || half} />
          </label>
          <label className="bc-muted" style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} disabled={busy} />
            Half day
          </label>
          <input className="bc-input" placeholder="Reason (optional)" style={{ flex: 1, minWidth: 160 }} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} />
          <button className="bc-btn" disabled={busy || !typeId || !start || (!half && !end)} onClick={() => run(async () => {
            await createLeaveRequest(activeOrg.id, { leaveTypeId: typeId, startDate: start, endDate: half ? start : end, halfDay: half || undefined, reason: reason || undefined });
            setTypeId(''); setStart(''); setEnd(''); setHalf(false); setReason('');
          })}>Submit</button>
        </div>
      </div>

      {/* My requests */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>My requests</div>
        <div style={{ display: 'grid', gap: 8 }}>
          {mine.length === 0 && <p className="bc-muted">No requests yet.</p>}
          {mine.map((r) => (
            <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ fontSize: 13 }}>
                {r.start_date.slice(0, 10)} → {r.end_date.slice(0, 10)} · {Number(r.working_days)} day(s)
                {r.half_day && <span className="bc-chip" style={{ marginLeft: 6 }}>½ day</span>}{' '}
                <span className="bc-chip" style={{ background: STATUS_COLOR[r.status], color: '#fff' }}>{r.status}</span>
                {r.decision_note && <span className="bc-muted"> · {r.decision_note}</span>}
              </div>
              {(r.status === 'pending' || r.status === 'approved') && (
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => cancelLeaveRequest(activeOrg.id, r.id, r.version))}>Cancel</button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Manager: pending approvals */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Pending approvals</div>
        <div style={{ display: 'grid', gap: 8 }}>
          {all.length === 0 && <p className="bc-muted">No pending requests (or you are not a manager).</p>}
          {all.map((r) => (
            <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ fontSize: 13 }}>
                <b>{nameOf(r.user_id)}</b> · {r.start_date.slice(0, 10)} → {r.end_date.slice(0, 10)} · {Number(r.working_days)} day(s)
                {r.half_day && <span className="bc-chip" style={{ marginLeft: 6 }}>½ day</span>}
                {r.reason && <span className="bc-muted"> · {r.reason}</span>}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="bc-btn" disabled={busy} onClick={() => run(() => approveLeaveRequest(activeOrg.id, r.id, r.version))}>Approve</button>
                <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => { const note = prompt('Reason for rejection?'); if (note) void run(() => rejectLeaveRequest(activeOrg.id, r.id, r.version, note)); }}>Reject</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Manager: leave types */}
      <div className="bc-card">
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Leave types</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
          <input className="bc-input" placeholder="code (e.g. annual)" style={{ width: 140 }} value={tCode} onChange={(e) => setTCode(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Name" value={tName} onChange={(e) => setTName(e.target.value)} disabled={busy} />
          <input className="bc-input" type="number" placeholder="quota/yr" style={{ width: 100 }} value={tQuota} onChange={(e) => setTQuota(e.target.value)} disabled={busy} />
          <select className="bc-input" style={{ width: 130 }} value={tAccrual} onChange={(e) => setTAccrual(e.target.value as 'annual' | 'monthly')} disabled={busy}>
            <option value="annual">accrue yearly</option>
            <option value="monthly">accrue monthly</option>
          </select>
          <input className="bc-input" type="number" placeholder="carry cap" style={{ width: 100 }} value={tCarry} onChange={(e) => setTCarry(e.target.value)} disabled={busy} />
          <button className="bc-btn" disabled={busy || !tCode || !tName} onClick={() => run(async () => {
            await createLeaveType(activeOrg.id, { code: tCode.trim(), name: tName.trim(), annualQuotaDays: tQuota ? Number(tQuota) : undefined, accrual: tAccrual, carryForwardCap: tCarry ? Number(tCarry) : undefined });
            setTCode(''); setTName(''); setTQuota(''); setTAccrual('annual'); setTCarry('');
          })}>Add type</button>
        </div>
        <div style={{ fontSize: 13, display: 'grid', gap: 2 }}>
          {types.map((t) => (
            <div key={t.id} className="bc-muted">
              {t.name} ({t.code}) · {t.paid ? 'paid' : 'unpaid'} · quota {Number(t.annual_quota_days)}/yr · {t.accrual === 'monthly' ? 'monthly accrual' : 'yearly'}{Number(t.carry_forward_cap) > 0 ? ` · carry ≤${Number(t.carry_forward_cap)}` : ''} {t.active ? '' : '· inactive'}
            </div>
          ))}
        </div>
      </div>

      {/* Public holidays */}
      <div className="bc-card" style={{ marginTop: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Public holidays ({new Date().getUTCFullYear()})</div>
        <p className="bc-muted" style={{ marginTop: 0, fontSize: 12 }}>
          A holiday on a weekday is not counted as a working day in new requests. Existing requests keep the count
          they were created with.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
          <input className="bc-input" type="date" style={{ width: 170 }} value={hDate} onChange={(e) => setHDate(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Name (e.g. Republic Day)" value={hName} onChange={(e) => setHName(e.target.value)} disabled={busy} />
          <button className="bc-btn" disabled={busy || !hDate || !hName} onClick={() => run(async () => {
            await createHoliday(activeOrg.id, { date: hDate, name: hName.trim() });
            setHDate(''); setHName('');
          })}>Add holiday</button>
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          {holidays.length === 0 && <p className="bc-muted" style={{ fontSize: 13 }}>No holidays defined for this year.</p>}
          {holidays.map((h) => (
            <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
              <span className="bc-muted">{h.holiday_date} · {h.name}</span>
              <button className="bc-btn" style={{ background: 'var(--bc-secondary)', fontSize: 12, padding: '2px 8px' }} disabled={busy} onClick={() => run(() => deleteHoliday(activeOrg.id, h.id))}>Remove</button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
