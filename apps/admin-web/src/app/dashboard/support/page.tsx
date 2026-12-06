'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addTicketComment,
  createTicket,
  getSlaSettings,
  getTicket,
  getTicketAnalytics,
  getTicketWatchlist,
  listTickets,
  updateSlaSettings,
  updateTicket,
  type SlaSettings,
  type SlaWatchlist,
  type Ticket,
  type TicketAnalytics,
  type TicketComment,
  type TicketSla,
} from '@/lib/api';

const STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const;
const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
const CATEGORIES = ['incident', 'bug', 'request', 'question', 'other'] as const;

// Mirrors the server state machine for the triage buttons.
const NEXT: Record<string, string[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['waiting', 'resolved', 'open'],
  waiting: ['in_progress', 'resolved'],
  resolved: ['closed', 'in_progress'],
  closed: ['in_progress'],
};

const STATUS_COLOR: Record<string, string> = {
  open: '#8a6d1f', in_progress: '#1f5fa8', waiting: '#666', resolved: '#1f7a4d', closed: 'rgba(0,0,0,0.4)',
};
const PRIORITY_COLOR: Record<string, string> = {
  low: 'rgba(0,0,0,0.3)', medium: '#1f5fa8', high: '#8a6d1f', urgent: '#b23b3b',
};

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString() : '—';
}

/** Human "3h 20m" (or "2d 4h") from a signed millisecond span; sign dropped. */
function humanSpan(ms: number): string {
  const m = Math.round(Math.abs(ms) / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** An SLA badge: red if breached, green if met in time, amber if due soon, grey otherwise.
 *  While `paused` (ticket waiting on the requester) the countdown is frozen, shown in blue. */
function SlaBadge({ label, breached, done, remainingMs, paused }: { label: string; breached: boolean; done: boolean; remainingMs: number | null; paused?: boolean }) {
  const soon = !done && remainingMs !== null && remainingMs >= 0 && remainingMs < 6 * 3_600_000;
  const showPaused = !!paused && !done && !breached;
  const bg = breached ? '#b23b3b' : done ? '#1f7a4d' : showPaused ? '#1f5fa8' : soon ? '#8a6d1f' : 'rgba(0,0,0,0.12)';
  const fg = breached || done || soon || showPaused ? '#fff' : 'var(--bc-text)';
  const detail = remainingMs === null ? '' : breached
    ? ` ${humanSpan(remainingMs)} over`
    : done
      ? ' met'
      : showPaused
        ? ` ${humanSpan(remainingMs)} left · paused`
        : ` ${humanSpan(remainingMs)} left`;
  return <span className="bc-chip" style={{ background: bg, color: fg }}>{label}{detail}</span>;
}

function SlaBadges({ sla, status }: { sla: TicketSla; status: string }) {
  // The resolution clock is paused while the requester owes a response.
  const paused = status === 'waiting';
  return (
    <>
      <SlaBadge label="resp" breached={sla.responseBreached} done={sla.responded} remainingMs={sla.responseRemainingMs} />
      <SlaBadge label="resol" breached={sla.resolutionBreached} done={sla.resolved} remainingMs={sla.resolutionRemainingMs} paused={paused} />
    </>
  );
}

export default function SupportPage() {
  const { activeOrg } = useOrg();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState('medium');
  const [category, setCategory] = useState('question');

  // detail
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: Ticket; comments: TicketComment[] } | null>(null);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState('');

  // SLA policy + analytics (only load for ticket:manage holders; a 403 just hides them)
  const [sla, setSla] = useState<SlaSettings | null>(null);
  const [analytics, setAnalytics] = useState<TicketAnalytics | null>(null);
  const [watchlist, setWatchlist] = useState<SlaWatchlist | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try { setTickets(await listTickets(activeOrg.id, filter ? { status: filter } : undefined)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, filter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!activeOrg) return;
    getSlaSettings(activeOrg.id).then(setSla).catch(() => setSla(null));
    getTicketAnalytics(activeOrg.id).then(setAnalytics).catch(() => setAnalytics(null));
    getTicketWatchlist(activeOrg.id).then(setWatchlist).catch(() => setWatchlist(null));
  }, [activeOrg, tickets]);

  const refreshDetail = useCallback(async (id: string) => {
    if (!activeOrg) return;
    setDetail(await getTicket(activeOrg.id, id));
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopen?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); if (reopen) await refreshDetail(reopen); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  async function openTicket(id: string) {
    if (openId === id) { setOpenId(null); setDetail(null); return; }
    try { await refreshDetail(id); setOpenId(id); setResolution(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load ticket'); }
  }

  async function saveSla(field: string, value: number) {
    if (!activeOrg || !Number.isFinite(value) || value < 1) return;
    try {
      const policy = await updateSlaSettings(activeOrg.id, { [field]: Math.round(value) });
      setSla((s) => (s ? { ...s, policy } : s));
      await load(); // refresh the on-screen timers under the new windows
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to save SLA'); }
  }

  /** Escalation grace, in hours; 0 (or blank) disables escalation. */
  async function saveEscalation(value: number) {
    if (!activeOrg || !Number.isFinite(value) || value < 0) return;
    try {
      await updateSlaSettings(activeOrg.id, { escalationHours: Math.round(value) });
      setSla(await getSlaSettings(activeOrg.id)); // refresh escalationHours
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to save escalation'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Support</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>Internal help desk — raise, triage and resolve tickets. Internal notes are hidden from the requester.</p>
      {error && <p className="bc-error">{error}</p>}

      {/* Analytics (agents only) */}
      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
            <div style={{ fontWeight: 700 }}>Help-desk health</div>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} total</span>
            <span className="bc-chip" style={{ background: '#1f5fa8', color: '#fff' }}>{analytics.open} open</span>
            {analytics.unanswered > 0 && <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff' }}>{analytics.unanswered} unanswered</span>}
            <span className="bc-chip" style={{ background: analytics.sla.responseBreached + analytics.sla.resolutionBreached > 0 ? '#b23b3b' : '#1f7a4d', color: '#fff' }}>
              SLA breach: {analytics.sla.responseBreached} resp / {analytics.sla.resolutionBreached} resol
            </span>
            <span className="bc-muted" style={{ fontSize: 13 }}>
              avg first response {analytics.avgFirstResponseHours === null ? '—' : `${analytics.avgFirstResponseHours}h`}
              {' · '}avg resolution {analytics.avgResolutionHours === null ? '—' : `${analytics.avgResolutionHours}h`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {analytics.byPriority.filter((p) => p.count > 0).map((p) => (
              <span key={p.priority} className="bc-chip" style={{ background: 'rgba(0,0,0,0.06)' }}>{p.priority}: {p.count}</span>
            ))}
            {analytics.byCategory.map((c) => (
              <span key={c.category} className="bc-chip" style={{ background: 'rgba(0,0,0,0.06)' }}>{c.category}: {c.count}</span>
            ))}
          </div>
        </div>
      )}

      {/* SLA watchlist — the at-risk queue (agents only) */}
      {watchlist && watchlist.items.length > 0 && (() => {
        const meta: Record<string, { label: string; bg: string }> = {
          escalating: { label: 'Escalating', bg: '#b23b3b' },
          breached: { label: 'Breached', bg: '#c2570f' },
          due_soon: { label: 'Due soon', bg: '#8a6d1f' },
        };
        const fmtH = (ms: number) => `${Math.round((ms / 3_600_000) * 10) / 10}h`;
        return (
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
              <div style={{ fontWeight: 700 }}>SLA watchlist</div>
              {watchlist.counts.escalating > 0 && <span className="bc-chip" style={{ background: '#b23b3b', color: '#fff' }}>{watchlist.counts.escalating} escalating</span>}
              {watchlist.counts.breached > 0 && <span className="bc-chip" style={{ background: '#c2570f', color: '#fff' }}>{watchlist.counts.breached} breached</span>}
              {watchlist.counts.dueSoon > 0 && <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff' }}>{watchlist.counts.dueSoon} due soon</span>}
              <span className="bc-muted" style={{ fontSize: 13 }}>worst first</span>
            </div>
            <div style={{ display: 'grid', gap: 4 }}>
              {watchlist.items.slice(0, 8).map((i) => (
                <button
                  key={i.id}
                  onClick={() => void openTicket(i.id)}
                  style={{ display: 'flex', gap: 8, alignItems: 'center', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}
                >
                  <span className="bc-chip" style={{ background: meta[i.level].bg, color: '#fff', minWidth: 78, textAlign: 'center' }}>{meta[i.level].label}</span>
                  <span className="bc-muted" style={{ fontSize: 12, width: 64 }}>{i.number}</span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.subject}</span>
                  <span className="bc-muted" style={{ fontSize: 12 }}>{i.milestone === 'response' ? 'first response' : 'resolution'}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: i.overdueMs > 0 ? '#b23b3b' : '#8a6d1f', width: 96, textAlign: 'right' }}>
                    {i.overdueMs > 0 ? `${fmtH(i.overdueMs)} overdue` : `in ${fmtH(i.remainingMs)}`}
                  </span>
                </button>
              ))}
            </div>
            {watchlist.items.length > 8 && (
              <div className="bc-muted" style={{ fontSize: 12, marginTop: 6 }}>+{watchlist.items.length - 8} more at risk</div>
            )}
          </div>
        );
      })()}

      {/* Create */}
      <div className="bc-card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>New ticket</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <input className="bc-input" placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={busy} />
          <textarea className="bc-input" placeholder="Describe the problem" value={body} onChange={(e) => setBody(e.target.value)} disabled={busy} rows={3} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="bc-input" value={category} onChange={(e) => setCategory(e.target.value)} disabled={busy}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className="bc-input" value={priority} onChange={(e) => setPriority(e.target.value)} disabled={busy}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <button className="bc-btn" disabled={busy || !subject.trim() || !body.trim()} onClick={() => run(async () => {
              await createTicket(activeOrg.id, { subject: subject.trim(), body: body.trim(), category, priority });
              setSubject(''); setBody(''); setPriority('medium'); setCategory('question');
            })}>Raise ticket</button>
          </div>
        </div>
      </div>

      {/* SLA policy (agents only) */}
      {sla && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>SLA windows (hours)</div>
          <p className="bc-muted" style={{ marginTop: 0, fontSize: 12 }}>
            First-response and resolution targets per priority. Blank falls back to the default. Changes re-time the tickets above.
          </p>
          <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th style={{ padding: '2px 10px 2px 0' }}>Priority</th>
                <th style={{ padding: '2px 10px' }}>Response</th>
                <th style={{ padding: '2px 10px' }}>Resolution</th>
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map((p) => (
                <tr key={p}>
                  <td style={{ padding: '3px 10px 3px 0', textTransform: 'capitalize' }}>{p}</td>
                  <td style={{ padding: '3px 10px' }}>
                    <input className="bc-input" type="number" min={1} max={8760} style={{ width: 80 }} disabled={busy}
                      defaultValue={sla.policy[p].responseHours}
                      onBlur={(e) => void saveSla(`${p}ResponseHours`, Number(e.target.value))} />
                  </td>
                  <td style={{ padding: '3px 10px' }}>
                    <input className="bc-input" type="number" min={1} max={8760} style={{ width: 80 }} disabled={busy}
                      defaultValue={sla.policy[p].resolutionHours}
                      onBlur={(e) => void saveSla(`${p}ResolutionHours`, Number(e.target.value))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Escalation grace (hours)</span>
            <input className="bc-input" type="number" min={0} max={8760} style={{ width: 90 }} disabled={busy}
              defaultValue={sla.escalationHours ?? 0}
              onBlur={(e) => void saveEscalation(Number(e.target.value))} />
            <span className="bc-muted" style={{ fontSize: 12 }}>
              {sla.escalationHours
                ? `A breach overdue by ${sla.escalationHours}h escalates to the owners.`
                : 'Escalation disabled (0). Set hours to alert owners on a stale breach.'}
            </span>
          </div>
        </div>
      )}

      {/* Filter */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="bc-chip" style={{ cursor: 'pointer', background: filter === '' ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === '' ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter('')}>all</button>
        {STATUSES.map((s) => (
          <button key={s} className="bc-chip" style={{ cursor: 'pointer', background: filter === s ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === s ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter(s)}>{s}</button>
        ))}
      </div>

      {/* List */}
      <div style={{ display: 'grid', gap: 10 }}>
        {tickets.length === 0 && <p className="bc-muted">No tickets.</p>}
        {tickets.map((t) => (
          <div key={t.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  <span className="bc-muted" style={{ fontWeight: 400 }}>{t.number}</span> {t.subject}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  <span className="bc-chip" style={{ background: STATUS_COLOR[t.status], color: '#fff' }}>{t.status}</span>
                  <span className="bc-chip" style={{ background: PRIORITY_COLOR[t.priority], color: '#fff' }}>{t.priority}</span>
                  <span className="bc-chip">{t.category}</span>
                  <SlaBadges sla={t.sla} status={t.status} />
                  <span className="bc-muted" style={{ fontSize: 12, alignSelf: 'center' }}>raised {fmt(t.created_at)}</span>
                </div>
              </div>
              <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void openTicket(t.id)}>{openId === t.id ? 'Close' : 'Open'}</button>
            </div>

            {openId === t.id && detail && detail.ticket.id === t.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 10 }}>
                <p style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{detail.ticket.body}</p>
                {detail.ticket.resolution && (
                  <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff', display: 'inline-block' }}>Resolution: {detail.ticket.resolution}</p>
                )}

                {/* Triage */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}>
                  {(NEXT[detail.ticket.status] ?? []).map((s) => {
                    const needsResolution = s === 'resolved';
                    return (
                      <button key={s} className="bc-btn" disabled={busy} onClick={() => run(
                        () => updateTicket(activeOrg.id, t.id, detail.ticket.version, { status: s, resolution: needsResolution ? (resolution.trim() || undefined) : undefined }),
                        t.id,
                      )}>→ {s}</button>
                    );
                  })}
                  <select className="bc-input" value={detail.ticket.priority} disabled={busy}
                    onChange={(e) => run(() => updateTicket(activeOrg.id, t.id, detail.ticket.version, { priority: e.target.value }), t.id)}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>priority: {p}</option>)}
                  </select>
                </div>
                {(NEXT[detail.ticket.status] ?? []).includes('resolved') && (
                  <input className="bc-input" placeholder="Resolution note (required to resolve)" value={resolution} onChange={(e) => setResolution(e.target.value)} disabled={busy} style={{ marginBottom: 8 }} />
                )}

                {/* Thread */}
                <div style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
                  {detail.comments.length === 0 && <div className="bc-muted" style={{ fontSize: 13 }}>No comments yet.</div>}
                  {detail.comments.map((c) => (
                    <div key={c.id} style={{ padding: 8, borderRadius: 6, background: c.internal ? 'rgba(138,109,31,0.12)' : 'rgba(0,0,0,0.04)' }}>
                      {c.internal && <span className="bc-chip" style={{ background: '#8a6d1f', color: '#fff', marginRight: 6 }}>internal</span>}
                      <span style={{ whiteSpace: 'pre-wrap' }}>{c.body}</span>
                      <div className="bc-muted" style={{ fontSize: 11, marginTop: 2 }}>{fmt(c.created_at)}</div>
                    </div>
                  ))}
                </div>

                {/* Reply */}
                <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
                  <textarea className="bc-input" placeholder="Add a comment" value={reply} onChange={(e) => setReply(e.target.value)} disabled={busy} rows={2} style={{ flex: 1 }} />
                  <div style={{ display: 'grid', gap: 4 }}>
                    <label className="bc-muted" style={{ fontSize: 12 }}>
                      <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} disabled={busy} /> internal
                    </label>
                    <button className="bc-btn" disabled={busy || !reply.trim()} onClick={() => run(async () => {
                      await addTicketComment(activeOrg.id, t.id, { body: reply.trim(), internal });
                      setReply(''); setInternal(false);
                    }, t.id)}>Send</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
