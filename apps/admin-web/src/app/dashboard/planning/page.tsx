'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addActivityResource,
  addDependency,
  createActivity,
  deleteActivity,
  getSchedule,
  listActivityResources,
  listProjects,
  removeActivityResource,
  removeDependency,
  setScheduleBaseline,
  updateActivity,
  type ActivityResource,
  type Project,
  type Schedule,
  type ScheduleActivity,
} from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;
const today = () => new Date().toISOString().slice(0, 10);

export default function PlanningPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [start, setStart] = useState(today());
  const [sched, setSched] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new activity
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('1');
  const [milestone, setMilestone] = useState(false);

  // new dependency
  const [predId, setPredId] = useState('');
  const [succId, setSuccId] = useState('');
  const [depType, setDepType] = useState<'FS' | 'SS' | 'FF' | 'SF'>('FS');
  const [lag, setLag] = useState('0');

  // resources for a selected activity
  const [selected, setSelected] = useState<ScheduleActivity | null>(null);
  const [resources, setResources] = useState<ActivityResource[]>([]);
  const [resType, setResType] = useState<'labor' | 'equipment' | 'material' | 'subcontractor'>('labor');
  const [resName, setResName] = useState('');
  const [resUnits, setResUnits] = useState('1');
  const [resRate, setResRate] = useState('0');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const s = await getSchedule(activeOrg.id, projectId, start);
      setSched(s);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load schedule'); }
  }, [activeOrg, projectId, start]);

  useEffect(() => { void load(); }, [load]);

  const openResources = useCallback(async (a: ScheduleActivity) => {
    if (!activeOrg) return;
    setSelected(a);
    try { setResources(await listActivityResources(activeOrg.id, a.id)); }
    catch { setResources([]); }
  }, [activeOrg]);

  async function addActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !name.trim()) return;
    try {
      await createActivity(activeOrg.id, projectId, {
        name: name.trim(),
        durationDays: milestone ? 0 : Number(duration) || 0,
        isMilestone: milestone,
        sortOrder: (sched?.activities.length ?? 0) + 1,
      });
      setName(''); setDuration('1'); setMilestone(false);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs schedule:write + project membership)'); }
  }

  async function patchActivity(a: ScheduleActivity, patch: { durationDays?: number; percentComplete?: number }) {
    if (!activeOrg) return;
    try { await updateActivity(activeOrg.id, a.id, a.version, patch); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Update failed'); await load(); }
  }

  async function removeActivity(a: ScheduleActivity) {
    if (!activeOrg || !window.confirm(`Delete “${a.name}” and its links/resources?`)) return;
    try { await deleteActivity(activeOrg.id, a.id); if (selected?.id === a.id) setSelected(null); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Delete failed'); }
  }

  async function addDep(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !predId || !succId) return;
    try {
      await addDependency(activeOrg.id, projectId, { predecessorId: predId, successorId: succId, type: depType, lagDays: Number(lag) || 0 });
      setLag('0');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to link (would it create a cycle?)'); }
  }

  async function dropDep(id: string) {
    if (!activeOrg) return;
    try { await removeDependency(activeOrg.id, id); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to remove link'); }
  }

  async function addRes(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !resName.trim()) return;
    try {
      await addActivityResource(activeOrg.id, selected.id, { resourceType: resType, name: resName.trim(), units: Number(resUnits) || 0, rate: Number(resRate) || 0 });
      setResName(''); setResUnits('1'); setResRate('0');
      await openResources(selected);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add resource'); }
  }

  async function dropRes(id: string) {
    if (!activeOrg || !selected) return;
    try { await removeActivityResource(activeOrg.id, id); await openResources(selected); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to remove resource'); }
  }

  async function baseline() {
    if (!activeOrg || !projectId) return;
    try { const r = await setScheduleBaseline(activeOrg.id, projectId, start); await load(); setError(null); window.alert(`Baseline captured for ${r.baselined} activities from ${r.startDate}.`); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs schedule:baseline)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const acts = sched?.activities ?? [];
  const D = Math.max(sched?.projectDurationDays ?? 0, 1);
  const nameOf = (id: string) => acts.find((a) => a.id === id)?.name ?? '—';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Planning — schedule, critical path & resources</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <div><label className="bc-label" htmlFor="pp">Project</label>
          <select id="pp" className="bc-input" style={{ maxWidth: 300 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="ps">Schedule start (data date)</label>
          <input id="ps" type="date" className="bc-input" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <button className="bc-btn" onClick={baseline} title="Freeze today's computed dates as the baseline (needs schedule:baseline)">Set baseline</button>
      </div>

      {sched && (
        <div className="bc-card" style={{ marginBottom: 16, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div>Duration <strong>{sched.projectDurationDays} days</strong></div>
          <div>Finish <strong>{sched.finishDate ?? '—'}</strong></div>
          <div>Progress <strong>{Number(sched.percentComplete)}%</strong></div>
          <div title="Σ units × rate × duration across all assigned resources">Planned cost <strong>{inr(sched.plannedCost)}</strong></div>
          <div>Critical activities <strong>{sched.criticalPath.length}</strong></div>
          {sched.hasCycle && <div className="bc-error" style={{ margin: 0 }}>⚠ Dependency cycle — dates unavailable until resolved.</div>}
        </div>
      )}

      <form onSubmit={addActivity} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 180 }}><label className="bc-label" htmlFor="an">Activity</label><input id="an" className="bc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Foundation" /></div>
        <div><label className="bc-label" htmlFor="ad">Duration (days)</label><input id="ad" className="bc-input" style={{ width: 120 }} value={duration} onChange={(e) => setDuration(e.target.value)} inputMode="numeric" disabled={milestone} /></div>
        <label className="bc-label" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={milestone} onChange={(e) => setMilestone(e.target.checked)} /> Milestone</label>
        <button className="bc-btn" disabled={!name.trim()}>Add activity</button>
      </form>

      {/* Gantt table */}
      <div className="bc-card" style={{ marginBottom: 16, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--bc-muted, #888)' }}>
              <th style={{ padding: '6px 8px' }}>Activity</th>
              <th style={{ padding: '6px 8px' }}>Dur</th>
              <th style={{ padding: '6px 8px' }}>Start</th>
              <th style={{ padding: '6px 8px' }}>Finish</th>
              <th style={{ padding: '6px 8px' }}>Float</th>
              <th style={{ padding: '6px 8px', minWidth: 220 }}>Timeline</th>
              <th style={{ padding: '6px 8px' }}>%</th>
              <th style={{ padding: '6px 8px' }}></th>
            </tr>
          </thead>
          <tbody>
            {acts.length === 0 && <tr><td colSpan={8} className="bc-muted" style={{ padding: 10 }}>No activities yet — add one above.</td></tr>}
            {acts.map((a) => {
              const left = (a.earlyStart / D) * 100;
              const width = Math.max(((a.earlyFinish - a.earlyStart) / D) * 100, a.is_milestone ? 0 : 1.5);
              return (
                <tr key={a.id} style={{ borderTop: '1px solid var(--bc-border, #eee)', background: selected?.id === a.id ? 'var(--bc-subtle, #f6f8ff)' : undefined }}>
                  <td style={{ padding: '6px 8px' }}>
                    <button className="bc-link" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', textAlign: 'left' }} onClick={() => openResources(a)}>
                      {a.is_milestone ? '◆ ' : ''}{a.name}
                    </button>
                    {a.critical && !sched?.hasCycle && <span className="bc-chip" style={{ marginLeft: 6, background: 'var(--bc-accent, #c0392b)', color: '#fff' }}>critical</span>}
                  </td>
                  <td style={{ padding: '6px 8px' }}>
                    {a.is_milestone ? '—' : (
                      <input className="bc-input" style={{ width: 54 }} defaultValue={a.duration_days} inputMode="numeric"
                        onBlur={(e) => { const v = Number(e.target.value); if (v >= 0 && v !== a.duration_days) void patchActivity(a, { durationDays: v }); }} />
                    )}
                  </td>
                  <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{a.startDate ?? `d+${a.earlyStart}`}</td>
                  <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{a.finishDate ?? `d+${a.earlyFinish}`}</td>
                  <td style={{ padding: '6px 8px' }}>{a.totalFloat}</td>
                  <td style={{ padding: '6px 8px' }}>
                    <div style={{ position: 'relative', height: 14, background: 'var(--bc-border, #eee)', borderRadius: 4 }}>
                      <div style={{ position: 'absolute', left: `${left}%`, width: `${width}%`, minWidth: a.is_milestone ? 10 : 2, height: 14, borderRadius: 4, background: a.critical && !sched?.hasCycle ? 'var(--bc-accent, #c0392b)' : 'var(--bc-accent2, #2d6cdf)', transform: a.is_milestone ? 'rotate(45deg)' : undefined }} />
                    </div>
                  </td>
                  <td style={{ padding: '6px 8px' }}>
                    <input className="bc-input" style={{ width: 56 }} defaultValue={Number(a.percent_complete)} inputMode="numeric"
                      onBlur={(e) => { const v = Number(e.target.value); if (v >= 0 && v <= 100 && v !== Number(a.percent_complete)) void patchActivity(a, { percentComplete: v }); }} />
                  </td>
                  <td style={{ padding: '6px 8px' }}><button className="bc-btn" onClick={() => removeActivity(a)}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        {/* Dependencies */}
        <div>
          <h2 style={{ fontSize: 16 }}>Dependencies</h2>
          <form onSubmit={addDep} className="bc-card" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
            <div><label className="bc-label" htmlFor="dp">Predecessor</label>
              <select id="dp" className="bc-input" style={{ maxWidth: 160 }} value={predId} onChange={(e) => setPredId(e.target.value)}>
                <option value="">—</option>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div><label className="bc-label" htmlFor="ds">Successor</label>
              <select id="ds" className="bc-input" style={{ maxWidth: 160 }} value={succId} onChange={(e) => setSuccId(e.target.value)}>
                <option value="">—</option>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div><label className="bc-label" htmlFor="dt">Type</label>
              <select id="dt" className="bc-input" style={{ width: 76 }} value={depType} onChange={(e) => setDepType(e.target.value as 'FS' | 'SS' | 'FF' | 'SF')}>
                <option>FS</option><option>SS</option><option>FF</option><option>SF</option>
              </select>
            </div>
            <div><label className="bc-label" htmlFor="dl">Lag</label><input id="dl" className="bc-input" style={{ width: 56 }} value={lag} onChange={(e) => setLag(e.target.value)} inputMode="numeric" /></div>
            <button className="bc-btn" disabled={!predId || !succId || predId === succId}>Link</button>
          </form>
          <div style={{ display: 'grid', gap: 8 }}>
            {(sched?.dependencies ?? []).length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No links.</p></div> :
              sched!.dependencies.map((d) => (
                <div key={d.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>{nameOf(d.predecessor_id)} <span className="bc-muted">→ {d.dep_type}{d.lag_days ? ` ${d.lag_days > 0 ? '+' : ''}${d.lag_days}d` : ''} →</span> {nameOf(d.successor_id)}</span>
                  <button className="bc-btn" onClick={() => dropDep(d.id)}>✕</button>
                </div>
              ))}
          </div>
        </div>

        {/* Resources for the selected activity */}
        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `Resources — ${selected.name}` : 'Resources'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Click an activity name to assign labour, equipment, material or a subcontractor. Planned cost = units × rate × duration.</p></div>
          ) : (
            <>
              <form onSubmit={addRes} className="bc-card" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                <div><label className="bc-label" htmlFor="rt">Type</label>
                  <select id="rt" className="bc-input" value={resType} onChange={(e) => setResType(e.target.value as typeof resType)}>
                    <option value="labor">Labour</option><option value="equipment">Equipment</option><option value="material">Material</option><option value="subcontractor">Subcontractor</option>
                  </select>
                </div>
                <div style={{ flex: 1, minWidth: 120 }}><label className="bc-label" htmlFor="rn">Name</label><input id="rn" className="bc-input" value={resName} onChange={(e) => setResName(e.target.value)} placeholder="Mason crew" /></div>
                <div><label className="bc-label" htmlFor="ru">Units</label><input id="ru" className="bc-input" style={{ width: 66 }} value={resUnits} onChange={(e) => setResUnits(e.target.value)} inputMode="decimal" /></div>
                <div><label className="bc-label" htmlFor="rr">Rate/day ₹</label><input id="rr" className="bc-input" style={{ width: 90 }} value={resRate} onChange={(e) => setResRate(e.target.value)} inputMode="decimal" /></div>
                <button className="bc-btn" disabled={!resName.trim()}>Assign</button>
              </form>
              <div style={{ display: 'grid', gap: 8 }}>
                {resources.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No resources on this activity.</p></div> :
                  resources.map((r) => (
                    <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span><span className="bc-chip">{r.resource_type}</span> {r.name} <span className="bc-muted">· {Number(r.units)} × {inr(r.rate)}/day → {inr(r.planned_cost)}</span></span>
                      <button className="bc-btn" onClick={() => dropRes(r.id)}>✕</button>
                    </div>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
