'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  cancelWorkOrder,
  completeWorkOrder,
  createSchedule,
  getMaintenanceCompliance,
  listAssets,
  listProjects,
  listSchedules,
  listWorkOrders,
  pauseSchedule,
  resumeSchedule,
  runMaintenance,
  verifyWorkOrder,
  type Asset,
  type MaintenanceCompliance,
  type MaintenanceSchedule,
  type Project,
  type WorkOrder,
} from '@/lib/api';

const WO_STATUSES = ['', 'open', 'completed', 'verified', 'cancelled'];

function isOverdue(due: string): boolean {
  return new Date(due) < new Date(new Date().toISOString().slice(0, 10));
}

export default function MaintenancePage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [schedules, setSchedules] = useState<MaintenanceSchedule[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [compliance, setCompliance] = useState<MaintenanceCompliance | null>(null);
  const [woStatus, setWoStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // new schedule
  const [assetId, setAssetId] = useState('');
  const [title, setTitle] = useState('');
  const [frequencyDays, setFrequencyDays] = useState('90');
  const [firstDue, setFirstDue] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  useEffect(() => {
    if (!activeOrg || !projectId) return;
    listAssets(activeOrg.id, projectId, 'active').then((a) => { setAssets(a); setAssetId((c) => c || a[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg, projectId]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [s, w, c] = await Promise.all([
        listSchedules(activeOrg.id),
        listWorkOrders(activeOrg.id, woStatus ? { status: woStatus } : {}),
        getMaintenanceCompliance(activeOrg.id).catch(() => null),
      ]);
      setSchedules(s); setWorkOrders(w); setCompliance(c); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, woStatus]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true); setNote(null);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  const assetTag = (id: string) => assets.find((a) => a.id === id)?.tag ?? id.slice(0, 8);

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 16 }}>
        <div>
          <h1 style={{ marginTop: 0 }}>Planned preventive maintenance</h1>
          <p className="bc-muted" style={{ marginTop: 0 }}>
            Recurring maintenance schedules against assets. Running PPM raises a work order for everything due today and
            advances each schedule. A completed work order is signed off by a second person.
          </p>
        </div>
        <button
          className="bc-btn"
          disabled={busy}
          onClick={() => run(async () => {
            const { created } = await runMaintenance(activeOrg.id);
            setNote(created.length ? `Generated ${created.length} work order(s).` : 'Nothing due — no work orders generated.');
          })}
        >
          Run PPM now
        </button>
      </div>

      {error && <p className="bc-error">{error}</p>}
      {note && <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{note}</p>}

      {compliance && compliance.total > 0 && (
        <div className="bc-card" style={{ margin: '12px 0 16px' }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>PPM compliance — all assets</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{compliance.onTimeRate == null ? '—' : `${compliance.onTimeRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Done on time</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>of completed work</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{compliance.completionRate == null ? '—' : `${compliance.completionRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Completion</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{compliance.done} of {compliance.total - compliance.cancelled} in scope</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: compliance.overdue > 0 ? '#b23b3b' : undefined }}>{compliance.overdue}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Overdue</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{compliance.dueSoon} due soon</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{compliance.open}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>work orders</div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Schedules */}
        <div>
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginTop: 0 }}>New schedule</h3>
            <label className="bc-label">Project</label>
            <select className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <label className="bc-label" style={{ marginTop: 8 }}>Asset</label>
            <select className="bc-input" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              {assets.length === 0 && <option value="">No active assets on this project</option>}
              {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} · {a.name}</option>)}
            </select>
            <input className="bc-input" style={{ marginTop: 8 }} placeholder="Title (e.g. Quarterly service)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <label className="bc-muted" style={{ fontSize: 12 }}>Every (days)<input className="bc-input" type="number" min={1} max={3650} value={frequencyDays} onChange={(e) => setFrequencyDays(e.target.value)} /></label>
              <label className="bc-muted" style={{ fontSize: 12 }}>First due<input className="bc-input" type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} /></label>
            </div>
            <button
              className="bc-btn"
              style={{ marginTop: 10 }}
              disabled={busy || !assetId || title.trim().length < 2 || !firstDue || Number(frequencyDays) < 1}
              onClick={() => run(async () => {
                await createSchedule(activeOrg.id, { assetId, title: title.trim(), frequencyDays: Number(frequencyDays), firstDue });
                setTitle(''); setFirstDue('');
              })}
            >
              Create schedule
            </button>
          </div>

          <div className="bc-card">
            <h3 style={{ marginTop: 0 }}>Schedules</h3>
            {schedules.length === 0 ? <p className="bc-muted">No schedules yet.</p> : schedules.map((s) => (
              <div key={s.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <strong>{s.code}</strong> · {s.title} <span className="bc-chip">{s.status}</span>
                  <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                    {assetTag(s.asset_id)} · every {s.frequency_days}d · next due {s.next_due}
                    {isOverdue(s.next_due) && s.status === 'active' ? ' · due' : ''}
                  </div>
                </div>
                <button className="bc-btn" disabled={busy} onClick={() => run(() =>
                  s.status === 'active' ? pauseSchedule(activeOrg.id, s.id, s.version) : resumeSchedule(activeOrg.id, s.id, s.version),
                )}>{s.status === 'active' ? 'Pause' : 'Resume'}</button>
              </div>
            ))}
          </div>
        </div>

        {/* Work orders */}
        <div>
          <div className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Work orders</h3>
              <select className="bc-input" style={{ width: 'auto' }} value={woStatus} onChange={(e) => setWoStatus(e.target.value)}>
                {WO_STATUSES.map((s) => <option key={s} value={s}>{s || 'all statuses'}</option>)}
              </select>
            </div>
            {workOrders.length === 0 ? <p className="bc-muted">No work orders.</p> : workOrders.map((w) => (
              <div key={w.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '10px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong>{w.code}</strong> · {w.title} <span className="bc-chip">{w.status}</span>
                    <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                      {assetTag(w.asset_id)} · due {w.due_date}{isOverdue(w.due_date) && w.status === 'open' ? ' · overdue' : ''}
                      {w.schedule_id ? '' : ' · ad-hoc'}
                      {w.notes ? ` · ${w.notes}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'start' }}>
                    {w.status === 'open' && <button className="bc-btn" disabled={busy} onClick={() => run(async () => {
                      const notes = window.prompt('What was done?');
                      if (notes && notes.trim()) await completeWorkOrder(activeOrg.id, w.id, w.version, notes.trim());
                    })}>Complete</button>}
                    {w.status === 'open' && <button className="bc-btn" disabled={busy} style={{ background: 'var(--bc-secondary)' }} onClick={() => run(() => cancelWorkOrder(activeOrg.id, w.id, w.version))}>Cancel</button>}
                    {w.status === 'completed' && <button className="bc-btn" disabled={busy} title="Must be a different person from whoever completed it" onClick={() => run(() => verifyWorkOrder(activeOrg.id, w.id, w.version))}>Verify</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
