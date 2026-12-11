'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addActionItem,
  createMeeting,
  getMeeting,
  getMeetingActionAnalytics,
  issueMeeting,
  listMeetings,
  listProjects,
  removeActionItem,
  reopenMeeting,
  setActionStatus,
  type ActionItem,
  type Meeting,
  type MeetingActionAnalytics,
  type MeetingDetail,
  type Project,
} from '@/lib/api';

const STATUS_COLOR: Record<string, string> = {
  draft: 'rgba(0,0,0,0.08)', issued: '#2d6cdf',
};
const ACTION_COLOR: Record<string, string> = {
  open: 'rgba(0,0,0,0.08)', in_progress: '#b7791f', done: '#1f7a4d', cancelled: '#b23b3b',
};
const ACTION_NEXT: Record<string, { label: string; to: string }[]> = {
  open: [{ label: 'Start', to: 'in_progress' }, { label: 'Done', to: 'done' }, { label: 'Cancel', to: 'cancelled' }],
  in_progress: [{ label: 'Done', to: 'done' }, { label: 'Cancel', to: 'cancelled' }],
  done: [{ label: 'Reopen', to: 'open' }],
  cancelled: [{ label: 'Reopen', to: 'open' }],
};

function Chip({ status, map }: { status: string; map: Record<string, string> }) {
  const bg = map[status] ?? 'rgba(0,0,0,0.08)';
  const fg = status === 'draft' || status === 'open' ? 'var(--bc-text)' : '#fff';
  return <span className="bc-chip" style={{ background: bg, color: fg }}>{status.replace('_', ' ')}</span>;
}

export default function MeetingsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [actions, setActions] = useState<MeetingActionAnalytics | null>(null);
  const [sel, setSel] = useState<MeetingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [actionDesc, setActionDesc] = useState('');
  const [actionAssignee, setActionAssignee] = useState('');
  const [actionDue, setActionDue] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [list, an] = await Promise.all([
        listMeetings(activeOrg.id, projectId),
        getMeetingActionAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setMeetings(list);
      setActions(an);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSel(null); }, [load]);

  const open = useCallback(async (id: string) => {
    if (!activeOrg) return;
    try { setSel(await getMeeting(activeOrg.id, id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load minutes'); }
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopenId?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); if (reopenId) await open(reopenId); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;
  const m = sel?.meeting;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Meeting minutes</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Record the minutes of a site or coordination meeting and its action items, then issue to freeze them.
        Issued minutes stay fixed, but each action item keeps moving — open → in progress → done — as the work is tracked.
      </p>

      <div className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <label className="bc-label" htmlFor="proj">Project</label>
          <select id="proj" className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {actions && actions.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Action items — across this project&apos;s meetings</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{actions.open}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>of {actions.total} total</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: actions.overdue > 0 ? '#b23b3b' : undefined }}>{actions.overdue}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Overdue</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{actions.dueSoon} due soon</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{actions.completionRate == null ? '—' : `${actions.completionRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Closed</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{actions.done} done (excl. cancelled)</div>
            </div>
            {actions.byAssignee.length > 0 && (
              <div style={{ marginLeft: 'auto', minWidth: 220 }}>
                <div className="bc-muted" style={{ fontSize: 11, marginBottom: 4 }}>open load by owner</div>
                <div style={{ display: 'grid', gap: 3 }}>
                  {actions.byAssignee.slice(0, 5).map((o) => (
                    <div key={o.assignee} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                      <span>{o.assignee}</span>
                      <span style={{ display: 'flex', gap: 8 }}>
                        {o.overdue > 0 && <span style={{ color: '#b23b3b', fontWeight: 700 }}>{o.overdue} overdue</span>}
                        <span className="bc-muted">{o.open} open</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {error && <p className="bc-error">{error}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Create + list */}
        <div>
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginTop: 0 }}>New minutes</h3>
            <input className="bc-input" placeholder="Title (e.g. Weekly site coordination)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <label className="bc-label" style={{ marginTop: 10 }} htmlFor="mdate">Meeting date</label>
            <input id="mdate" type="date" className="bc-input" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} />
            <button className="bc-btn" style={{ marginTop: 10 }} disabled={busy || !projectId || title.trim().length < 2} onClick={() => run(async () => {
              await createMeeting(activeOrg.id, { projectId, title: title.trim(), meetingDate });
              setTitle('');
            })}>Create draft</button>
          </div>

          <div className="bc-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                  <th style={{ padding: '8px 10px' }}>Code</th><th style={{ padding: '8px 10px' }}>Title</th>
                  <th style={{ padding: '8px 10px' }}>Date</th><th style={{ padding: '8px 10px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {meetings.length === 0
                  ? <tr><td colSpan={4} className="bc-muted" style={{ padding: 10 }}>No minutes on this project.</td></tr>
                  : meetings.map((mt) => (
                    <tr key={mt.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', cursor: 'pointer', background: sel?.meeting.id === mt.id ? 'rgba(0,0,0,0.03)' : undefined }} onClick={() => open(mt.id)}>
                      <td style={{ padding: '8px 10px' }}>{mt.code}</td>
                      <td style={{ padding: '8px 10px' }}>{mt.title}</td>
                      <td style={{ padding: '8px 10px' }}>{mt.meeting_date}</td>
                      <td style={{ padding: '8px 10px' }}><Chip status={mt.status} map={STATUS_COLOR} /></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail */}
        <div>
          {!m ? <p className="bc-muted">Select minutes to record action items and issue them.</p> : (
            <div className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0 }}>{m.code} · {m.title}</h3>
                  <div style={{ marginTop: 4 }}><Chip status={m.status} map={STATUS_COLOR} /> <span className="bc-muted" style={{ fontSize: 13 }}>{m.meeting_date}</span></div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {m.status === 'draft' && <button className="bc-btn" disabled={busy} onClick={() => run(() => issueMeeting(activeOrg.id, m.id, m.version), m.id)}>Issue</button>}
                  {m.status === 'issued' && <button className="bc-btn" disabled={busy} style={{ background: 'var(--bc-secondary)' }} onClick={() => run(() => reopenMeeting(activeOrg.id, m.id, m.version), m.id)}>Reopen</button>}
                </div>
              </div>

              {m.status === 'draft' && (
                <>
                  <div style={{ margin: '16px 0', borderTop: '1px solid rgba(0,0,0,0.08)' }} />
                  <h4 style={{ margin: '0 0 8px' }}>Add an action item</h4>
                  <input className="bc-input" placeholder="What needs doing" value={actionDesc} onChange={(e) => setActionDesc(e.target.value)} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <input className="bc-input" style={{ flex: 1 }} placeholder="Assignee" value={actionAssignee} onChange={(e) => setActionAssignee(e.target.value)} />
                    <input className="bc-input" type="date" value={actionDue} onChange={(e) => setActionDue(e.target.value)} />
                    <button className="bc-btn" disabled={busy || actionDesc.trim().length < 2} onClick={() => run(async () => {
                      await addActionItem(activeOrg.id, m.id, {
                        description: actionDesc.trim(),
                        assignee: actionAssignee.trim() || undefined,
                        dueDate: actionDue || undefined,
                      });
                      setActionDesc(''); setActionAssignee(''); setActionDue('');
                    }, m.id)}>Add</button>
                  </div>
                </>
              )}

              <div style={{ marginTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Action items ({sel.actionItems.length})</h4>
                {sel.actionItems.length === 0 ? <p className="bc-muted">No action items yet.</p> : sel.actionItems.map((it: ActionItem) => (
                  <div key={it.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '8px 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
                      <div>
                        <span className="bc-muted" style={{ fontSize: 13 }}>#{it.seq}</span> {it.description}
                        <div className="bc-muted" style={{ fontSize: 12, marginTop: 2 }}>
                          {it.assignee ? `@${it.assignee}` : 'Unassigned'}{it.due_date ? ` · due ${it.due_date}` : ''}
                        </div>
                      </div>
                      <Chip status={it.status} map={ACTION_COLOR} />
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                      {(ACTION_NEXT[it.status] ?? []).map((t) => (
                        <button key={t.to} className="bc-btn" style={{ padding: '2px 10px', fontSize: 13 }} disabled={busy}
                          onClick={() => run(() => setActionStatus(activeOrg.id, m.id, it.id, t.to), m.id)}>{t.label}</button>
                      ))}
                      {m.status === 'draft' && (
                        <button className="bc-btn" style={{ padding: '2px 10px', fontSize: 13, background: 'var(--bc-secondary)' }} disabled={busy}
                          onClick={() => run(() => removeActionItem(activeOrg.id, m.id, it.id), m.id)}>Remove</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
