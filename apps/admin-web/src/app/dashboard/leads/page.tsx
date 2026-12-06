'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addLeadActivity,
  convertLead,
  createLead,
  getLead,
  leadAnalytics,
  leadFollowUps,
  leadPipeline,
  listLeads,
  setLeadFollowUp,
  updateLead,
  type Lead,
  type LeadActivity,
  type LeadAnalytics,
  type LeadFollowUp,
  type Pipeline,
} from '@/lib/api';

const STAGES = ['new', 'qualified', 'proposal', 'won', 'lost'] as const;
const SOURCES = ['referral', 'website', 'tender', 'cold', 'other'] as const;

// Stage moves available through update (won is reached only by converting).
const NEXT: Record<string, string[]> = {
  new: ['qualified', 'lost'],
  qualified: ['proposal', 'new', 'lost'],
  proposal: ['qualified', 'lost'],
  lost: ['qualified'],
  won: [],
};
const STAGE_COLOR: Record<string, string> = {
  new: '#666', qualified: '#1f5fa8', proposal: '#8a6d1f', won: '#1f7a4d', lost: '#b23b3b',
};
const FOLLOWUP_COLOR: Record<string, string> = { overdue: '#b23b3b', due: '#8a6d1f', upcoming: '#1f5fa8', none: '#666' };

function money(v: string | number) {
  return Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
}
function fmt(ts: string | null) { return ts ? new Date(ts).toLocaleString() : '—'; }

export default function LeadsPage() {
  const { activeOrg } = useOrg();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [analytics, setAnalytics] = useState<LeadAnalytics | null>(null);
  const [dueFollowUps, setDueFollowUps] = useState<LeadFollowUp[]>([]);
  const [followUpAt, setFollowUpAt] = useState('');
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [value, setValue] = useState('');
  const [source, setSource] = useState('other');

  // detail
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ lead: Lead; activities: LeadActivity[] } | null>(null);
  const [note, setNote] = useState('');
  const [lostReason, setLostReason] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [ls, pipe, due, ana] = await Promise.all([
        listLeads(activeOrg.id, filter ? { stage: filter } : undefined),
        leadPipeline(activeOrg.id),
        leadFollowUps(activeOrg.id, 'due'),
        leadAnalytics(activeOrg.id),
      ]);
      setLeads(ls); setPipeline(pipe); setDueFollowUps(due); setAnalytics(ana); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, filter]);

  useEffect(() => { void load(); }, [load]);

  const refreshDetail = useCallback(async (id: string) => {
    if (!activeOrg) return;
    setDetail(await getLead(activeOrg.id, id));
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopen?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); if (reopen) await refreshDetail(reopen); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  async function openLead(id: string) {
    if (openId === id) { setOpenId(null); setDetail(null); return; }
    try {
      const d = await getLead(activeOrg!.id, id);
      setDetail(d); setOpenId(id); setLostReason('');
      setFollowUpAt(d.lead.next_follow_up_at ? d.lead.next_follow_up_at.slice(0, 16) : '');
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load lead'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Leads (CRM)</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>Sales pipeline — capture, qualify and convert opportunities into projects.</p>
      {error && <p className="bc-error">{error}</p>}

      {/* Pipeline summary */}
      {pipeline && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          {STAGES.map((s) => {
            const row = pipeline.stages.find((x) => x.stage === s);
            return (
              <div key={s} className="bc-card" style={{ flex: '1 1 140px', minWidth: 140 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="bc-chip" style={{ background: STAGE_COLOR[s], color: '#fff' }}>{s}</span>
                  <span className="bc-muted" style={{ fontSize: 12 }}>{row?.count ?? 0}</span>
                </div>
                <div style={{ fontWeight: 700, marginTop: 6 }}>{money(row?.value ?? 0)}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>weighted {money(row?.weighted ?? 0)}</div>
              </div>
            );
          })}
          <div className="bc-card" style={{ flex: '1 1 160px', minWidth: 160, background: 'rgba(31,122,77,0.08)' }}>
            <div style={{ fontWeight: 700 }}>Pipeline</div>
            <div style={{ marginTop: 6 }}>value {money(pipeline.totalValue)}</div>
            <div className="bc-muted" style={{ fontSize: 13 }}>weighted {money(pipeline.totalWeighted)}</div>
          </div>
        </div>
      )}

      {/* Win/loss analytics */}
      {analytics && analytics.closed > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 10 }}>
            <div style={{ fontWeight: 700 }}>Win / loss</div>
            <span className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>
              win rate {analytics.winRate === null ? '—' : `${analytics.winRate}%`}
            </span>
            <span className="bc-muted" style={{ fontSize: 13 }}>
              {analytics.won} won · {analytics.lost} lost · {analytics.open} open
            </span>
            <span className="bc-muted" style={{ fontSize: 13 }}>
              · won {money(analytics.wonValue)} · lost {money(analytics.lostValue)}
              {analytics.avgWonValue !== null && ` · avg won ${money(analytics.avgWonValue)}`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 260px', minWidth: 240 }}>
              <div className="bc-muted" style={{ fontSize: 12, marginBottom: 4 }}>By source</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {analytics.bySource.map((s) => (
                  <div key={s.source} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                    <span style={{ fontWeight: 600, minWidth: 80 }}>{s.source}</span>
                    <span className="bc-muted">{s.count} leads</span>
                    <span className="bc-muted">· {s.won}W/{s.lost}L</span>
                    <span style={{ marginLeft: 'auto' }}>{s.winRate === null ? '—' : `${s.winRate}%`}</span>
                  </div>
                ))}
              </div>
            </div>
            {analytics.lostReasons.length > 0 && (
              <div style={{ flex: '1 1 220px', minWidth: 200 }}>
                <div className="bc-muted" style={{ fontSize: 12, marginBottom: 4 }}>Why we lost</div>
                <div style={{ display: 'grid', gap: 4 }}>
                  {analytics.lostReasons.map((r) => (
                    <div key={r.reason} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
                      <span style={{ minWidth: 0 }}>{r.reason}</span>
                      <span className="bc-muted" style={{ marginLeft: 'auto' }}>{r.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Follow-ups due */}
      {dueFollowUps.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16, borderLeft: '4px solid #8a6d1f' }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Follow-ups due ({dueFollowUps.length})</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {dueFollowUps.map((f) => (
              <div key={f.lead.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="bc-chip" style={{ background: FOLLOWUP_COLOR[f.state], color: '#fff' }}>{f.state}</span>
                <span className="bc-muted" style={{ fontSize: 13 }}>{f.lead.number}</span>
                <span style={{ fontWeight: 600 }}>{f.lead.title}</span>
                <span className="bc-muted" style={{ fontSize: 12 }}>· {fmt(f.lead.next_follow_up_at)}</span>
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)', padding: '2px 10px' }} disabled={busy} onClick={() => void openLead(f.lead.id)}>Open</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create */}
      <div className="bc-card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>New lead</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <input className="bc-input" placeholder="Opportunity title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="bc-input" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} disabled={busy} />
            <input className="bc-input" type="number" min={0} placeholder="Estimated value" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} style={{ width: 160 }} />
            <select className="bc-input" value={source} onChange={(e) => setSource(e.target.value)} disabled={busy}>
              {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button className="bc-btn" disabled={busy || !title.trim()} onClick={() => run(async () => {
              await createLead(activeOrg.id, { title: title.trim(), company: company.trim() || undefined, estimatedValue: value ? Number(value) : undefined, source });
              setTitle(''); setCompany(''); setValue(''); setSource('other');
            })}>Add lead</button>
          </div>
        </div>
      </div>

      {/* Filter */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="bc-chip" style={{ cursor: 'pointer', background: filter === '' ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === '' ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter('')}>all</button>
        {STAGES.map((s) => (
          <button key={s} className="bc-chip" style={{ cursor: 'pointer', background: filter === s ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === s ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter(s)}>{s}</button>
        ))}
      </div>

      {/* List */}
      <div style={{ display: 'grid', gap: 10 }}>
        {leads.length === 0 && <p className="bc-muted">No leads.</p>}
        {leads.map((l) => (
          <div key={l.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  <span className="bc-muted" style={{ fontWeight: 400 }}>{l.number}</span> {l.title}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="bc-chip" style={{ background: STAGE_COLOR[l.stage], color: '#fff' }}>{l.stage}</span>
                  {l.company && <span className="bc-muted" style={{ fontSize: 13 }}>{l.company}</span>}
                  <span className="bc-muted" style={{ fontSize: 13 }}>· {money(l.estimated_value)} {l.currency}</span>
                  <span className="bc-muted" style={{ fontSize: 12 }}>· {l.source}</span>
                </div>
              </div>
              <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void openLead(l.id)}>{openId === l.id ? 'Close' : 'Open'}</button>
            </div>

            {openId === l.id && detail && detail.lead.id === l.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 10 }}>
                {detail.lead.notes && <p style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{detail.lead.notes}</p>}
                {detail.lead.converted_project_id && (
                  <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff', display: 'inline-block' }}>Converted → project {detail.lead.converted_project_id.slice(0, 8)}…</p>
                )}
                {detail.lead.lost_reason && <p className="bc-chip" style={{ background: '#b23b3b', color: '#fff', display: 'inline-block' }}>Lost: {detail.lead.lost_reason}</p>}

                {/* Stage actions */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}>
                  {(NEXT[detail.lead.stage] ?? []).map((s) => (
                    <button key={s} className="bc-btn" disabled={busy} onClick={() => run(
                      () => updateLead(activeOrg.id, l.id, detail.lead.version, { stage: s, lostReason: s === 'lost' ? (lostReason.trim() || undefined) : undefined }),
                      l.id,
                    )}>→ {s}</button>
                  ))}
                  {['new', 'qualified', 'proposal'].includes(detail.lead.stage) && (
                    <button className="bc-btn" style={{ background: '#1f7a4d' }} disabled={busy} onClick={() => run(
                      () => convertLead(activeOrg.id, l.id, detail.lead.version, {}),
                      l.id,
                    )}>Convert to project</button>
                  )}
                </div>
                {(NEXT[detail.lead.stage] ?? []).includes('lost') && (
                  <input className="bc-input" placeholder="Reason (required to mark lost)" value={lostReason} onChange={(e) => setLostReason(e.target.value)} disabled={busy} style={{ marginBottom: 8 }} />
                )}

                {/* Follow-up reminder (open leads only) */}
                {['new', 'qualified', 'proposal'].includes(detail.lead.stage) && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                    <span className="bc-muted" style={{ fontSize: 13 }}>Next follow-up:</span>
                    <input className="bc-input" type="datetime-local" value={followUpAt} onChange={(e) => setFollowUpAt(e.target.value)} disabled={busy} />
                    <button className="bc-btn" disabled={busy || !followUpAt} onClick={() => run(
                      () => setLeadFollowUp(activeOrg.id, l.id, detail.lead.version, new Date(followUpAt).toISOString()), l.id,
                    )}>Set</button>
                    {detail.lead.next_follow_up_at && (
                      <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(
                        () => setLeadFollowUp(activeOrg.id, l.id, detail.lead.version, null), l.id,
                      )}>Clear</button>
                    )}
                  </div>
                )}

                {/* Activity timeline */}
                <div style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
                  {detail.activities.length === 0 && <div className="bc-muted" style={{ fontSize: 13 }}>No activity yet.</div>}
                  {detail.activities.map((a) => (
                    <div key={a.id} style={{ padding: 8, borderRadius: 6, background: 'rgba(0,0,0,0.04)' }}>
                      <span className="bc-chip" style={{ marginRight: 6 }}>{a.kind}</span>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{a.body}</span>
                      <div className="bc-muted" style={{ fontSize: 11, marginTop: 2 }}>{fmt(a.occurred_at)}</div>
                    </div>
                  ))}
                </div>

                {/* Log activity */}
                <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
                  <textarea className="bc-input" placeholder="Log a call, meeting or note" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} rows={2} style={{ flex: 1 }} />
                  <button className="bc-btn" disabled={busy || !note.trim()} onClick={() => run(async () => {
                    await addLeadActivity(activeOrg.id, l.id, { body: note.trim() });
                    setNote('');
                  }, l.id)}>Log</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
