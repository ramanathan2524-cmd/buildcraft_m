'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  captureReportSnapshot,
  getRetentionSettings,
  listReportSnapshots,
  listScheduledJobs,
  tickScheduledJobs,
  updateRetentionSettings,
  upsertScheduledJob,
  type JobRun,
  type ReportSnapshot,
  type RetentionSettings,
  type ScheduledJob,
} from '@/lib/api';

const KINDS: { kind: string; label: string; desc: string }[] = [
  { kind: 'ppm_run', label: 'PPM run', desc: 'Materialise work orders for maintenance schedules that have come due.' },
  { kind: 'portfolio_alerts', label: 'Portfolio alerts', desc: 'Notify owners of warranty/DLP expiry and overdue PPM.' },
  { kind: 'webhook_dispatch', label: 'Webhook dispatch', desc: 'Fan new audit events out to subscribed endpoints and deliver pending webhooks.' },
  { kind: 'retention_sweep', label: 'Retention sweep', desc: 'Prune expired operational data — API-key usage counters, terminal webhook deliveries, old job-run logs.' },
  { kind: 'report_snapshot', label: 'Report snapshot', desc: 'Capture a point-in-time roll-up of portfolio health and the sales pipeline as a durable, queryable report.' },
];

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString() : '—';
}

export default function JobsPage() {
  const { activeOrg } = useOrg();
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [runs, setRuns] = useState<JobRun[]>([]);
  const [snapshots, setSnapshots] = useState<ReportSnapshot[]>([]);
  const [retention, setRetention] = useState<RetentionSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const d = await listScheduledJobs(activeOrg.id);
      setJobs(d.jobs); setRuns(d.recentRuns); setError(null);
      try { setRetention(await getRetentionSettings(activeOrg.id)); } catch { /* non-owner: leave null */ }
      try { setSnapshots(await listReportSnapshots(activeOrg.id)); } catch { /* no portfolio:read: leave empty */ }
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true); setNote(null);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;
  const byKind = (k: string) => jobs.find((j) => j.kind === k);

  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 16 }}>
        <div>
          <h1 style={{ marginTop: 0 }}>Scheduled jobs</h1>
          <p className="bc-muted" style={{ marginTop: 0 }}>
            Recurring org jobs. A scheduler calls the tick on a cadence; you can also run everything due now.
          </p>
        </div>
        <button className="bc-btn" disabled={busy} onClick={() => run(async () => {
          const r = await tickScheduledJobs(activeOrg.id);
          setNote(r.ran === 0 ? 'Nothing was due.' : `Ran ${r.ran} job(s): ${r.results.map((x) => `${x.kind} (${x.status})`).join(', ')}.`);
        })}>Run due jobs now</button>
      </div>

      {error && <p className="bc-error">{error}</p>}
      {note && <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{note}</p>}

      <div style={{ display: 'grid', gap: 12, marginBottom: 20 }}>
        {KINDS.map(({ kind, label, desc }) => {
          const j = byKind(kind);
          return (
            <div key={kind} className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{label} {j && <span className="bc-chip" style={{ background: j.enabled ? '#1f7a4d' : 'rgba(0,0,0,0.08)', color: j.enabled ? '#fff' : 'var(--bc-text)' }}>{j.enabled ? 'enabled' : 'paused'}</span>}</div>
                  <div className="bc-muted" style={{ fontSize: 13 }}>{desc}</div>
                  {j && (
                    <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                      every {j.frequency_hours}h · next {fmt(j.next_run_at)} · last {fmt(j.last_run_at)}
                      {j.last_status ? ` (${j.last_status})` : ''}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <label className="bc-muted" style={{ fontSize: 12 }}>
                    Every&nbsp;
                    <input className="bc-input" type="number" min={1} max={8760} defaultValue={j?.frequency_hours ?? 24}
                      style={{ width: 80 }} disabled={busy}
                      onBlur={(e) => { const v = Number(e.target.value); if (v >= 1 && v !== j?.frequency_hours) run(() => upsertScheduledJob(activeOrg.id, { kind, frequencyHours: v })); }} />
                    h
                  </label>
                  {!j || j.enabled
                    ? <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => upsertScheduledJob(activeOrg.id, { kind, enabled: false }))}>{j ? 'Pause' : 'Disable'}</button>
                    : <button className="bc-btn" disabled={busy} onClick={() => run(() => upsertScheduledJob(activeOrg.id, { kind, enabled: true }))}>Enable</button>}
                  {!j && <button className="bc-btn" disabled={busy} onClick={() => run(() => upsertScheduledJob(activeOrg.id, { kind, enabled: true }))}>Schedule</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {retention && (
        <div className="bc-card" style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 700 }}>Retention horizons</div>
          <p className="bc-muted" style={{ marginTop: 2, fontSize: 13 }}>
            How long the retention sweep keeps each high-volume table before pruning. Blank uses the platform default.
            The audit log and low-cardinality records are never pruned.
          </p>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {([
              ['apiKeyUsageDays', 'API-key usage counters'],
              ['webhookDeliveryDays', 'Webhook deliveries'],
              ['jobRunDays', 'Job-run logs'],
            ] as const).map(([key, label]) => (
              <label key={key} className="bc-muted" style={{ fontSize: 13, display: 'grid', gap: 2 }}>
                {label} (days)
                <input className="bc-input" type="number" min={1} max={3650} style={{ width: 120 }} disabled={busy}
                  defaultValue={retention[key]}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 1 && v <= 3650 && v !== retention[key]) {
                      run(async () => { await updateRetentionSettings(activeOrg.id, { [key]: v }); setNote(`${label} set to ${v} day(s).`); });
                    }
                  }} />
                <span style={{ fontSize: 11 }}>default {retention.defaults[key]}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <div style={{ fontWeight: 700 }}>Report snapshots</div>
          <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy}
            onClick={() => run(async () => { const s = await captureReportSnapshot(activeOrg.id); setNote(`Captured a report — ${s.payload.headline.attentionItems} item(s) need attention.`); })}>
            Capture now
          </button>
        </div>
        {snapshots.length === 0
          ? <p className="bc-muted" style={{ fontSize: 13, margin: 0 }}>No snapshots yet — capture one, or schedule the report job above.</p>
          : (
            <div style={{ display: 'grid', gap: 8 }}>
              {snapshots.slice(0, 8).map((s) => (
                <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 8 }}>
                  <span className="bc-chip" style={{ background: s.source === 'scheduled' ? '#1f5fa8' : 'rgba(0,0,0,0.08)', color: s.source === 'scheduled' ? '#fff' : 'var(--bc-text)' }}>{s.source}</span>
                  <span className="bc-muted">{fmt(s.generated_at)}</span>
                  <span>·&nbsp;{s.payload.projects} projects</span>
                  <span className="bc-chip" style={{ background: s.payload.headline.attentionItems > 0 ? '#8a6d1f' : '#1f7a4d', color: '#fff' }}>
                    {s.payload.headline.attentionItems} to action
                  </span>
                  <span className="bc-muted">· {s.payload.headline.openDefects} open defects</span>
                  <span className="bc-muted" style={{ marginLeft: 'auto' }}>
                    pipeline {s.payload.pipeline.open} open / {s.payload.pipeline.won} won · weighted {Math.round(s.payload.pipeline.totalWeighted).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
      </div>

      <div className="bc-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '10px 12px', fontWeight: 700 }}>Recent runs</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
              <th style={{ padding: '8px 10px' }}>Job</th><th style={{ padding: '8px 10px' }}>Status</th>
              <th style={{ padding: '8px 10px' }}>When</th><th style={{ padding: '8px 10px' }}>Detail</th>
            </tr>
          </thead>
          <tbody>
            {runs.length === 0
              ? <tr><td colSpan={4} className="bc-muted" style={{ padding: 10 }}>No runs yet.</td></tr>
              : runs.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                  <td style={{ padding: '8px 10px' }}>{r.kind}</td>
                  <td style={{ padding: '8px 10px' }}><span className="bc-chip" style={{ background: r.status === 'success' ? '#1f7a4d' : '#b23b3b', color: '#fff' }}>{r.status}</span></td>
                  <td style={{ padding: '8px 10px' }}>{fmt(r.finished_at)}</td>
                  <td style={{ padding: '8px 10px' }} className="bc-muted">{r.error ?? JSON.stringify(r.detail ?? {})}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
