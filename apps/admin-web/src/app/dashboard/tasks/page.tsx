'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createTask,
  listProjects,
  listTasks,
  updateTaskStatus,
  type Project,
  type Task,
} from '@/lib/api';

// Next status options per current status (mirrors the server state machine).
const NEXT: Record<string, string[]> = {
  open: ['in_progress', 'blocked', 'cancelled'],
  in_progress: ['blocked', 'done', 'cancelled'],
  blocked: ['in_progress', 'cancelled'],
  done: ['verified', 'in_progress'],
  verified: ['in_progress'],
  cancelled: ['open'],
};

export default function TasksPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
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

  const loadTasks = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    setLoading(true);
    setError(null);
    try {
      setTasks(await listTasks(activeOrg.id, projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, projectId]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !title.trim()) return;
    setError(null);
    try {
      await createTask(activeOrg.id, { projectId, title: title.trim() });
      setTitle('');
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    }
  }

  async function changeStatus(t: Task, status: string) {
    if (!activeOrg) return;
    setError(null);
    try {
      await updateTaskStatus(activeOrg.id, t.id, status, t.version);
      await loadTasks();
    } catch (err) {
      // A 409 here means someone else changed it — reload shows the latest.
      setError(err instanceof Error ? err.message : 'Failed to update task');
      await loadTasks();
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Tasks</h1>

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="proj">Project</label>
        <select id="proj" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.length === 0 && <option value="">No projects</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      {projectId && (
        <form onSubmit={onCreate} className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end' }}>
          <div style={{ flex: 1 }}>
            <label className="bc-label" htmlFor="tt">New task</label>
            <input id="tt" className="bc-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <button className="bc-btn" disabled={!title.trim()}>Add task</button>
        </form>
      )}

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'grid', gap: 10 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : tasks.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No tasks.</p></div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{t.title}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{t.priority} priority</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="bc-chip">{t.status}</span>
                <select
                  className="bc-input"
                  style={{ width: 'auto' }}
                  value=""
                  onChange={(e) => e.target.value && changeStatus(t, e.target.value)}
                  aria-label={`Change status of ${t.title}`}
                >
                  <option value="">Change…</option>
                  {(NEXT[t.status] ?? []).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
