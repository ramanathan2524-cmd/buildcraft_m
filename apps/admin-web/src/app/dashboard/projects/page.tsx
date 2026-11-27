'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { createProject, listProjects, type Project } from '@/lib/api';

export default function ProjectsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setProjects(await listProjects(activeOrg.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await createProject(activeOrg.id, { name: name.trim() });
      setName('');
      await load();
    } catch (err) {
      // e.g. a site engineer (no project:create) gets a 403 surfaced here.
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Projects — {activeOrg.name}</h1>

      <form onSubmit={onCreate} className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', maxWidth: 640 }}>
        <div style={{ flex: 1 }}>
          <label className="bc-label" htmlFor="pname">New project name</label>
          <input id="pname" className="bc-input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="bc-btn" disabled={creating || !name.trim()}>
          {creating ? 'Creating…' : 'Create'}
        </button>
      </form>

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
        {loading ? (
          <p className="bc-muted">Loading projects…</p>
        ) : projects.length === 0 ? (
          <div className="bc-card"><p style={{ margin: 0 }} className="bc-muted">No projects yet.</p></div>
        ) : (
          projects.map((p) => (
            <div key={p.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{p.name}</div>
                <div className="bc-muted" style={{ fontSize: 13 }}>{p.type}</div>
              </div>
              <span className="bc-chip">{p.status}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
