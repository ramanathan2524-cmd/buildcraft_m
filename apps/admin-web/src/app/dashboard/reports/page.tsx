'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  generateDailyReport,
  listProjects,
  submitDailyReport,
  updateDailyReport,
  type DailyReport,
  type Project,
} from '@/lib/api';

const METRIC_LABELS: Record<string, string> = {
  attendance_count: 'Attendance',
  tasks_completed: 'Tasks completed',
  issues_raised: 'Issues raised',
  safety_incidents: 'Safety incidents',
  inspections: 'Inspections',
  media_uploaded: 'Photos/media',
};

export default function ReportsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<DailyReport | null>(null);
  const [summary, setSummary] = useState('');
  const [weather, setWeather] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => {
      setProjects(p);
      setProjectId((cur) => cur || p[0]?.id || '');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [activeOrg]);

  const generate = useCallback(async () => {
    if (!activeOrg || !projectId || !date) return;
    setBusy(true);
    setError(null);
    try {
      const r = await generateDailyReport(activeOrg.id, { projectId, reportDate: date });
      setReport(r);
      setSummary(r.summary ?? '');
      setWeather(r.weather ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate report');
    } finally {
      setBusy(false);
    }
  }, [activeOrg, projectId, date]);

  async function save() {
    if (!activeOrg || !report) return;
    try {
      const r = await updateDailyReport(activeOrg.id, report.id, { summary, weather }, report.version);
      setReport(r);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save'); }
  }

  async function submit() {
    if (!activeOrg || !report) return;
    try {
      const r = await submitDailyReport(activeOrg.id, report.id, report.version);
      setReport(r);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to submit (needs report:submit)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Daily reports</h1>

      <div className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <div>
          <label className="bc-label" htmlFor="rp">Project</label>
          <select id="rp" className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="bc-label" htmlFor="rd">Date</label>
          <input id="rd" type="date" className="bc-input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="bc-btn" onClick={generate} disabled={busy || !projectId}>Generate / refresh</button>
      </div>

      {error && <p className="bc-error">{error}</p>}

      {report && (
        <div className="bc-card" style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>{report.report_date}</h2>
            <span className="bc-chip">{report.status}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 12, marginTop: 14 }}>
            {Object.entries(report.metrics).map(([k, v]) => (
              <div key={k} style={{ border: '1px solid var(--bc-border)', borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--bc-primary)' }}>{v}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{METRIC_LABELS[k] ?? k}</div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 16 }}>
            <label className="bc-label" htmlFor="rw">Weather</label>
            <input id="rw" className="bc-input" value={weather} disabled={report.status !== 'draft'} onChange={(e) => setWeather(e.target.value)} />
            <label className="bc-label" htmlFor="rs" style={{ marginTop: 12 }}>Summary / site notes</label>
            <textarea id="rs" className="bc-input" style={{ minHeight: 100 }} value={summary} disabled={report.status !== 'draft'} onChange={(e) => setSummary(e.target.value)} />
          </div>

          {report.status === 'draft' && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
              <button className="bc-btn" style={{ background: 'var(--bc-primary)' }} onClick={save}>Save draft</button>
              <button className="bc-btn" onClick={submit}>Submit for the day</button>
            </div>
          )}
          {report.status === 'submitted' && <p className="bc-muted" style={{ marginBottom: 0 }}>Submitted — locked for editing.</p>}
        </div>
      )}
    </section>
  );
}
