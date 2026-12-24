'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  getProjectSummary, listDailyReports, listDrawings, listIssues, listPermits, listTasks, updateProgress,
  type ProjectHealth, type ProjectPhase, type ProjectSummary,
} from '@/lib/api';
import { day, rupees } from '../../land/format';
import { useOrg } from '../../OrgProvider';
import { money, problem } from '../../studio';
import '../../studio.css';

const PHASES: Record<ProjectPhase, string> = { design: 'Design', approvals: 'Approvals', construction: 'Construction', finishing: 'Finishing', handover: 'Handover' };
const HEALTH: Record<ProjectHealth, [string, string]> = { on_track: ['On track', 'good'], at_risk: ['At risk', 'ok'], delayed: ['Delayed', 'bad'], on_hold: ['On hold', ''] };
const words = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

interface Row { id: string; title: string; detail: string }
interface Tab { key: string; label: string; needs: string; href: string; empty: string; load: (orgId: string, id: string) => Promise<Row[]> }
const TABS: Tab[] = [
  { key: 'tasks', label: 'Tasks', needs: 'task:read', href: 'tasks', empty: 'No tasks yet.', load: async (o, p) => (await listTasks(o, p)).map((t) => ({ id: t.id, title: t.title, detail: `${words(t.status)}${t.due_at ? `, due ${day(t.due_at)}` : ''}` })) },
  { key: 'reports', label: 'Site reports', needs: 'report:read', href: 'reports', empty: 'No site reports yet.', load: async (o, p) => (await listDailyReports(o, p)).map((r) => ({ id: r.id, title: day(r.report_date), detail: r.summary || words(r.status) })) },
  { key: 'drawings', label: 'Drawings', needs: 'drawing:read', href: 'drawings', empty: 'No drawings yet.', load: async (o, p) => (await listDrawings(o, p)).map((d) => ({ id: d.id, title: `${d.number} ${d.title}`, detail: words(d.status) })) },
  { key: 'permits', label: 'Permits', needs: 'drawing:read', href: 'permits', empty: 'No permits listed yet.', load: async (o, p) => (await listPermits(o, p)).map((x) => ({ id: x.id, title: x.title, detail: words(x.status) })) },
  { key: 'issues', label: 'Issues', needs: 'issue:read', href: 'issues', empty: 'No issues raised.', load: async (o, p) => (await listIssues(o, p)).map((i) => ({ id: i.id, title: i.title, detail: `${words(i.severity)}, ${words(i.status).toLowerCase()}` })) },
];

function happened(a: ProjectSummary['activity'][number]): string {
  switch (a.kind) {
    case 'progress': return `Progress set to ${a.detail}%`;
    case 'report': return `Site report sent for ${day(a.detail)}`;
    case 'drawing': return `Drawing added: ${a.detail}`;
    case 'permit': return `Granted: ${a.detail}`;
    default: return `Issue raised: ${a.detail}`;
  }
}

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const may = (key: string) => !permissions || permissions.includes(key);
  const [data, setData] = useState<ProjectSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('summary');
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!orgId) return;
    let live = true;
    setData(null);
    setError(null);
    getProjectSummary(orgId, id).then((d) => live && setData(d)).catch((e) => live && setError(problem(e)));
    return () => { live = false; };
  }, [orgId, id]);

  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;
  const g = data?.progress;
  const tabs = TABS.filter((t) => may(t.needs));
  const current = tabs.find((t) => t.key === tab);

  return (
    <section className="st">
      <p style={{ margin: '0 0 6px' }}><Link href="/dashboard/projects">All projects</Link></p>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {!data && !error && <p className="bc-muted">Loading…</p>}
      {data && (
        <>
          <div className="st-head">
            <div><h1>{data.project.name}</h1><p>{[words(data.project.type), g && PHASES[g.phase], data.project.address].filter(Boolean).join(', ')}</p></div>
            {may('report:create') && !editing && <button className="bc-btn" onClick={() => setEditing(true)}>Update progress</button>}
          </div>
          {editing && <ProgressForm now={g ?? null} onCancel={() => setEditing(false)}
            onSave={async (v) => { setData(await updateProgress(orgId, id, v)); setEditing(false); }} />}
          <div className="st-band">
            <div>
              <strong>{g ? `${g.percent}% done` : data.planPercent != null ? `${Math.round(data.planPercent)}% done` : 'Not started'}</strong>
              <span>{g ? `${PHASES[g.phase]}, updated ${day(g.created_at)}` : data.planPercent != null ? 'From the project plan' : 'No progress reported yet'}</span>
              <progress max={100} value={g?.percent ?? data.planPercent ?? 0} aria-label="Progress" />
            </div>
            {g && <div><strong>{HEALTH[g.status][0]}</strong><span>{g.note || 'Current state'}</span></div>}
            {data.money && <div><strong>{rupees(data.money.value)}</strong><span>Client contract value</span></div>}
            {data.money && (
              <div><strong>{rupees(data.money.received)}</strong>
                <span>{data.money.value > 0 ? `Received, ${rupees(Math.max(0, data.money.value - data.money.received))} still to come` : 'Received'}</span></div>
            )}
          </div>
          <div className="st-tabs" role="tablist" aria-label="Project">
            {[{ key: 'summary', label: 'Summary' }, ...tabs].map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</button>)}
          </div>
          {current ? <TabList key={current.key} tab={current} orgId={orgId} projectId={id} /> : (
            <div className="st-split">
              <div>
                <h2>What happened lately</h2>
                {data.activity.length === 0 ? <p className="st-soft">Nothing yet. Site reports, drawings, permits and issues will show here.</p> : (
                  <ul className="st-list">{data.activity.map((a, k) => (
                    <li key={k} className="st-line"><span>{happened(a)}{a.by_name && <small style={{ display: 'block' }}>{a.by_name}</small>}</span><small>{day(a.at)}</small></li>
                  ))}</ul>
                )}
              </div>
              <div>
                <h2>Go to</h2>
                <ul className="st-list">
                  {[['building', 'Cost and rules', 'estimate:read'], ['vastu', 'Vastu review', 'drawing:read'], ['quote-checks', 'Quotation check', 'rfq:read'], ['permits', 'Permits', 'drawing:read']]
                    .filter(([, , need]) => may(need)).map(([path, label]) => <li key={path}><Link href={`/dashboard/${path}?project=${id}`}>{label}</Link></li>)}
                </ul>
                {data.planPercent != null && g && <p className="st-soft">The project plan says {Math.round(data.planPercent)}% done.</p>}
                {data.money && data.money.value > 0 && <p className="st-soft">Exact value {money(data.money.value)}, received {money(data.money.received)}.</p>}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function TabList({ tab, orgId, projectId }: { tab: Tab; orgId: string; projectId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    tab.load(orgId, projectId).then((r) => live && setRows(r)).catch((e) => live && setError(problem(e)));
    return () => { live = false; };
  }, [tab, orgId, projectId]);
  if (error) return <p className="bc-error" role="alert">{error}</p>;
  if (!rows) return <p className="bc-muted">Loading…</p>;
  return (
    <>
      {rows.length === 0 ? <p className="st-soft">{tab.empty}</p>
        : <ul className="st-list">{rows.slice(0, 15).map((r) => <li key={r.id} className="st-line"><strong>{r.title}</strong><small>{r.detail}</small></li>)}</ul>}
      <p><Link href={`/dashboard/${tab.href}?project=${projectId}`}>Open {tab.label.toLowerCase()}{rows.length > 15 ? `, all ${rows.length}` : ''}</Link></p>
    </>
  );
}

function ProgressForm({ now, onSave, onCancel }: {
  now: ProjectSummary['progress']; onCancel: () => void;
  onSave: (v: { percent: number; phase: ProjectPhase; status: ProjectHealth; note?: string }) => Promise<void>;
}) {
  const [percent, setPercent] = useState(now?.percent ?? 0);
  const [phase, setPhase] = useState<ProjectPhase>(now?.phase ?? 'design');
  const [status, setStatus] = useState<ProjectHealth>(now?.status ?? 'on_track');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="bc-card st-fields" style={{ marginBottom: 18 }} onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { await onSave({ percent, phase, status, note }); } catch (err) { setError(problem(err)); setBusy(false); }
    }}>
      <label className="st-wide"><span className="bc-label">How much is done: {percent}%</span>
        <input type="range" min={0} max={100} value={percent} onChange={(e) => setPercent(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--bc-secondary)' }} /></label>
      <label><span className="bc-label">Stage</span><select className="bc-input" value={phase} onChange={(e) => setPhase(e.target.value as ProjectPhase)}>{Object.entries(PHASES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label><span className="bc-label">How is it going?</span><select className="bc-input" value={status} onChange={(e) => setStatus(e.target.value as ProjectHealth)}>{Object.entries(HEALTH).map(([v, [l]]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="st-wide"><span className="bc-label">Note (optional)</span><input className="bc-input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {error && <p className="bc-error st-wide" role="alert">{error}</p>}
      <div className="st-row st-wide"><button className="bc-btn" disabled={busy}>Save progress</button><button type="button" className="bc-btn st-plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
