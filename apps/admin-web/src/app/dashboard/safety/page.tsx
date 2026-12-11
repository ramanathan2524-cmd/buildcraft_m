'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  getSafetyAnalytics,
  listEmergencyContacts,
  listProjects,
  listSafetyIncidents,
  reportSafetyIncident,
  updateSafetyIncident,
  type EmergencyContact,
  type Project,
  type SafetyAnalytics,
  type SafetyIncident,
} from '@/lib/api';

const NEXT: Record<string, string[]> = {
  reported: ['investigating', 'closed'],
  investigating: ['actioned', 'reported'],
  actioned: ['closed', 'investigating'],
  closed: ['investigating'],
};

export default function SafetyPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [incidents, setIncidents] = useState<SafetyIncident[]>([]);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [stats, setStats] = useState<SafetyAnalytics | null>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState('incident');
  const [severity, setSeverity] = useState('medium');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id)
      .then((p) => {
        setProjects(p);
        setProjectId((cur) => cur || p[0]?.id || '');
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load projects'));
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    setError(null);
    try {
      const [inc, con, an] = await Promise.all([
        listSafetyIncidents(activeOrg.id, projectId),
        listEmergencyContacts(activeOrg.id, projectId),
        getSafetyAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setIncidents(inc);
      setContacts(con);
      setStats(an);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load safety data');
    }
  }, [activeOrg, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onReport(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    try {
      await reportSafetyIncident(activeOrg.id, { projectId, title: title.trim(), type, severity });
      setTitle('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to report');
    }
  }

  async function changeStatus(inc: SafetyIncident, status: string) {
    if (!activeOrg) return;
    const patch: { status: string; correctiveAction?: string } = { status };
    if (status === 'closed') {
      const corrective = window.prompt('Corrective action taken?');
      if (!corrective) return;
      patch.correctiveAction = corrective;
    }
    try {
      await updateSafetyIncident(activeOrg.id, inc.id, patch, inc.version);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update');
      await load();
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Safety</h1>

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="sp">Project</label>
        <select id="sp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.length === 0 && <option value="">No projects</option>}
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {stats && stats.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Safety summary — this project</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: stats.openSerious > 0 ? '#b23b3b' : undefined }}>{stats.openSerious}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open high/critical</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>needs attention</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.open}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open events</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>of {stats.total} reported</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.closureRate == null ? '—' : `${stats.closureRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Closure rate</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>closed / all events</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.nearMissRatio == null ? '—' : `${stats.nearMissRatio}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Near-miss ratio</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>leading indicator</div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center', display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <span className="bc-chip">incident {stats.byType.incident}</span>
              <span className="bc-chip">near-miss {stats.byType.near_miss}</span>
              <span className="bc-chip">hazard {stats.byType.hazard}</span>
            </div>
          </div>
        </div>
      )}

      <div className="bc-card" style={{ marginBottom: 16, background: 'rgba(192,57,43,0.06)' }}>
        <div className="bc-label" style={{ marginBottom: 6 }}>Emergency contacts</div>
        {contacts.length === 0 ? (
          <p className="bc-muted" style={{ margin: 0 }}>No emergency contacts configured.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {contacts.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>{c.role ? ` (${c.role})` : ''} — <a href={`tel:${c.phone}`}>{c.phone}</a>
              </li>
            ))}
          </ul>
        )}
      </div>

      {projectId && (
        <form onSubmit={onReport} className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px' }}>
            <label className="bc-label" htmlFor="st">Report an incident / near-miss / hazard</label>
            <input id="st" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="bc-label" htmlFor="sty">Type</label>
            <select id="sty" className="bc-input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="incident">incident</option>
              <option value="near_miss">near_miss</option>
              <option value="hazard">hazard</option>
            </select>
          </div>
          <div>
            <label className="bc-label" htmlFor="ssev">Severity</label>
            <select id="ssev" className="bc-input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              {['low', 'medium', 'high', 'critical'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <button className="bc-btn" disabled={!title.trim()}>Report</button>
        </form>
      )}

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'grid', gap: 10 }}>
        {incidents.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No safety incidents.</p></div>
        ) : (
          incidents.map((i) => (
            <div key={i.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{i.title}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{i.type} · {i.severity}</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="bc-chip">{i.status}</span>
                <select
                  className="bc-input"
                  style={{ width: 'auto' }}
                  value=""
                  onChange={(e) => e.target.value && changeStatus(i, e.target.value)}
                  aria-label={`Change status of ${i.title}`}
                >
                  <option value="">Manage…</option>
                  {(NEXT[i.status] ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
