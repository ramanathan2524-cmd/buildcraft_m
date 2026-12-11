'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addEquipmentLog,
  assignEquipment,
  createEquipment,
  equipmentAction,
  getEquipmentAnalytics,
  listEquipment,
  listProjects,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_LOG_TYPES,
  type Equipment,
  type EquipmentAnalytics,
  type Project,
} from '@/lib/api';

const STATUS_TONE: Record<string, string> = {
  available: '#1f7a4d', assigned: '#2563a8', maintenance: '#b57f00', retired: '#6b7280',
};

function money(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function EquipmentPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [items, setItems] = useState<Equipment[]>([]);
  const [analytics, setAnalytics] = useState<EquipmentAnalytics | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // new equipment
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('excavator');
  const [ownership, setOwnership] = useState<'owned' | 'hired'>('owned');
  const [dailyRate, setDailyRate] = useState('');

  const projectName = useCallback((id: string | null) => projects.find((p) => p.id === id)?.name ?? '—', [projects]);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then(setProjects).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [rows, stats] = await Promise.all([
        listEquipment(activeOrg.id, { status: statusFilter || undefined }),
        getEquipmentAnalytics(activeOrg.id).catch(() => null),
      ]);
      setItems(rows);
      setAnalytics(stats);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load equipment'); }
  }, [activeOrg, statusFilter]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !name.trim()) return;
    await run(async () => {
      await createEquipment(activeOrg.id, {
        name: name.trim(), category, ownership,
        dailyRate: dailyRate ? Number(dailyRate) : undefined,
      });
      setName(''); setDailyRate('');
    });
  }

  async function assign(eq: Equipment) {
    if (!activeOrg) return;
    const pid = window.prompt(`Assign ${eq.code} to which project id?\n\n${projects.map((p) => `${p.name} — ${p.id}`).join('\n')}`);
    if (!pid) return;
    await run(() => assignEquipment(activeOrg.id, eq.id, pid.trim(), eq.version));
  }

  async function logUsage(eq: Equipment) {
    if (!activeOrg) return;
    const type = window.prompt(`Log type for ${eq.code}? (${EQUIPMENT_LOG_TYPES.join(' / ')})`, 'usage');
    if (!type || !EQUIPMENT_LOG_TYPES.includes(type as (typeof EQUIPMENT_LOG_TYPES)[number])) return;
    const hours = Number(window.prompt('Hours? (0 if n/a)', '0') ?? '0');
    const cost = Number(window.prompt('Cost? (0 if n/a)', '0') ?? '0');
    await run(() => addEquipmentLog(activeOrg.id, eq.id, { logType: type, hours: hours || 0, cost: cost || 0 }));
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const f = analytics?.fleet;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Equipment &amp; plant</h1>
      {error && <p className="bc-error">{error}</p>}

      {f && f.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Fleet</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{f.utilizationRate == null ? '—' : `${f.utilizationRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Utilisation</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>deployed / ready fleet</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{f.maintenanceRate == null ? '—' : `${f.maintenanceRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>In maintenance</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>of operational fleet</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{money(f.assignedDailyRate)}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Committed day-rate</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>sum over deployed plant</div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center', textAlign: 'right' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {(['available', 'assigned', 'maintenance', 'retired'] as const).map((s) => (
                  <span key={s} className="bc-chip" style={{ background: STATUS_TONE[s], color: '#fff' }}>{s} {f.byStatus[s]}</span>
                ))}
              </div>
              {analytics && (
                <div className="bc-muted" style={{ fontSize: 12, marginTop: 6 }}>
                  logs: {analytics.logs.byType.usage.hours}h usage · {money(analytics.logs.byType.maintenance.cost + analytics.logs.byType.breakdown.cost)} maintenance/breakdown cost
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <form onSubmit={add} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 180 }}><label className="bc-label" htmlFor="en">Name</label><input id="en" className="bc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Excavator 320" /></div>
        <div><label className="bc-label" htmlFor="ec">Category</label>
          <select id="ec" className="bc-input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {EQUIPMENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="eo">Ownership</label>
          <select id="eo" className="bc-input" value={ownership} onChange={(e) => setOwnership(e.target.value as 'owned' | 'hired')}>
            <option value="owned">owned</option><option value="hired">hired</option>
          </select>
        </div>
        <div><label className="bc-label" htmlFor="er">Daily rate</label><input id="er" className="bc-input" style={{ width: 110 }} value={dailyRate} onChange={(e) => setDailyRate(e.target.value)} inputMode="decimal" /></div>
        <button className="bc-btn" disabled={busy || !name.trim()}>Register</button>
      </form>

      <div className="bc-card" style={{ marginBottom: 12, display: 'flex', gap: 10, alignItems: 'end' }}>
        <div><label className="bc-label" htmlFor="ef">Status filter</label>
          <select id="ef" className="bc-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">all</option>
            {(['available', 'assigned', 'maintenance', 'retired'] as const).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        {items.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No equipment.</p></div> : items.map((eq) => (
          <div key={eq.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{eq.code} — {eq.name}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>
                {eq.category} · {eq.ownership} · rate {money(Number(eq.daily_rate))}
                {eq.status === 'assigned' ? ` · on ${projectName(eq.current_project_id)}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="bc-chip" style={{ background: STATUS_TONE[eq.status] ?? '#6b7280', color: '#fff' }}>{eq.status}</span>
              {eq.status === 'available' && <button className="bc-btn" disabled={busy} onClick={() => assign(eq)}>Assign</button>}
              {eq.status === 'assigned' && <button className="bc-btn" disabled={busy} onClick={() => run(() => equipmentAction(activeOrg.id, eq.id, 'release', eq.version))}>Release</button>}
              {(eq.status === 'available' || eq.status === 'assigned') && <button className="bc-btn" disabled={busy} style={{ background: 'var(--bc-secondary)' }} onClick={() => run(() => equipmentAction(activeOrg.id, eq.id, 'maintenance', eq.version))}>To maintenance</button>}
              {eq.status === 'maintenance' && <button className="bc-btn" disabled={busy} onClick={() => run(() => equipmentAction(activeOrg.id, eq.id, 'return', eq.version))}>Return</button>}
              {eq.status !== 'retired' && <button className="bc-btn" disabled={busy} style={{ background: '#6b7280' }} onClick={() => run(() => equipmentAction(activeOrg.id, eq.id, 'retire', eq.version))}>Retire</button>}
              <button className="bc-btn" disabled={busy} style={{ background: 'transparent', color: 'var(--bc-primary)', border: '1px solid var(--bc-border, #ccc)' }} onClick={() => logUsage(eq)}>Log</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
