'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { createIssue, getIssueAnalytics, listIssues, listProjects, updateIssue, type Issue, type IssueAnalytics, type Project } from '@/lib/api';

const NEXT: Record<string, string[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['resolved', 'open', 'closed'],
  resolved: ['verified', 'in_progress'],
  verified: ['closed', 'in_progress'],
  closed: ['in_progress'],
};
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const SEV_COLOR: Record<string, string> = {
  low: 'rgba(35,134,116,0.12)',
  medium: 'rgba(45,108,181,0.12)',
  high: 'rgba(224,138,30,0.14)',
  critical: 'rgba(192,57,43,0.14)',
};

export default function IssuesPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [stats, setStats] = useState<IssueAnalytics | null>(null);
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState('medium');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
    setLoading(true);
    setError(null);
    try {
      const [list, an] = await Promise.all([
        listIssues(activeOrg.id, projectId),
        getIssueAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setIssues(list);
      setStats(an);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load issues');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    setError(null);
    try {
      await createIssue(activeOrg.id, { projectId, title: title.trim(), severity });
      setTitle('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create issue');
    }
  }

  async function changeStatus(issue: Issue, status: string) {
    if (!activeOrg) return;
    setError(null);
    const patch: { status: string; correctiveAction?: string } = { status };
    if (status === 'resolved') {
      const corrective = window.prompt('Corrective action taken?');
      if (!corrective) return;
      patch.correctiveAction = corrective;
    }
    try {
      await updateIssue(activeOrg.id, issue.id, patch, issue.version);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update issue');
      await load();
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Issues &amp; snags</h1>

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="ip">Project</label>
        <select id="ip" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.length === 0 && <option value="">No projects</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      {projectId && (
        <form onSubmit={onCreate} className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end' }}>
          <div style={{ flex: 1 }}>
            <label className="bc-label" htmlFor="it">Describe the issue</label>
            <input id="it" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="bc-label" htmlFor="is">Severity</label>
            <select id="is" className="bc-input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <button className="bc-btn" disabled={!title.trim()}>Raise</button>
        </form>
      )}

      {stats && stats.total > 0 && (
        <div className="bc-card" style={{ marginTop: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Punch-list health — this project</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: stats.openSerious > 0 ? '#b23b3b' : undefined }}>{stats.openSerious}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open high/critical</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>needs attention</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.open}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Open</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{stats.pendingClosure} pending closeout</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.closureRate == null ? '—' : `${stats.closureRate}%`}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Closure rate</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>{stats.closed} of {stats.total} closed</div>
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: stats.aging.over30 > 0 ? '#8a6d1f' : undefined }}>{stats.aging.over30}</div>
              <div className="bc-muted" style={{ fontSize: 12 }}>Aged &gt; 30d</div>
              <div className="bc-muted" style={{ fontSize: 11 }}>
                {stats.aging.oldestDays == null ? 'none open' : `oldest ${stats.aging.oldestDays}d`}
              </div>
            </div>
            <div style={{ marginLeft: 'auto', alignSelf: 'center', textAlign: 'right' }}>
              <div className="bc-muted" style={{ fontSize: 11, marginBottom: 4 }}>open age</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <span className="bc-chip">0–7d {stats.aging.within7}</span>
                <span className="bc-chip">8–30d {stats.aging.within30}</span>
                <span className="bc-chip">31d+ {stats.aging.over30}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'grid', gap: 10 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : issues.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No issues.</p></div>
        ) : (
          issues.map((i) => (
            <div key={i.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{i.title}</div>
                <span className="bc-chip" style={{ background: SEV_COLOR[i.severity] }}>{i.severity}</span>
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
                  <option value="">Change…</option>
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
