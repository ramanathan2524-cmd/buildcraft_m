'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addProjectMember,
  createProject,
  listMembers,
  listProjectMembers,
  listProjects,
  removeProjectMember,
  type Member,
  type Project,
  type ProjectMember,
} from '@/lib/api';

function MembersPanel({ orgId, projectId, orgMembers }: { orgId: string; projectId: string; orgMembers: Member[] }) {
  const [members, setMembers] = useState<ProjectMember[] | null>(null);
  const [pick, setPick] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setMembers(await listProjectMembers(orgId, projectId)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load members'); }
  }, [orgId, projectId]);

  useEffect(() => { void load(); }, [load]);

  const enrolled = new Set((members ?? []).map((m) => m.user_id));
  const candidates = orgMembers.filter((m) => !enrolled.has(m.user_id));

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.08)', paddingTop: 12 }}>
      {error && <p className="bc-error">{error}</p>}
      {members === null ? <p className="bc-muted">Loading members…</p> : (
        <>
          {members.length === 0 ? <p className="bc-muted" style={{ margin: '0 0 8px' }}>No members enrolled.</p> : members.map((m) => (
            <div key={m.user_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
              <span>{m.display_name ?? m.email ?? m.user_id} <span className="bc-chip">{m.project_role}</span></span>
              <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => removeProjectMember(orgId, projectId, m.user_id))}>Remove</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <select className="bc-input" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Add a member…</option>
              {candidates.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name ?? m.email} ({m.primary_role})</option>)}
            </select>
            <button className="bc-btn" disabled={busy || !pick} onClick={() => run(async () => {
              const who = orgMembers.find((m) => m.user_id === pick);
              await addProjectMember(orgId, projectId, { userId: pick, projectRole: who?.primary_role });
              setPick('');
            })}>Add</button>
          </div>
          <p className="bc-muted" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
            Client members see only the projects they are enrolled on.
          </p>
        </>
      )}
    </div>
  );
}

export default function ProjectsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [orgMembers, setOrgMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setProjects(await listProjects(activeOrg.id));
      // Org member list drives the "add member" picker; it may 403 for non-admins.
      await listMembers(activeOrg.id).then(setOrgMembers).catch(() => setOrgMembers([]));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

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
            <div key={p.id} className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 700 }}><Link href={`/dashboard/projects/${p.id}`}>{p.name}</Link></div>
                  <div className="bc-muted" style={{ fontSize: 13 }}>{p.type}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className="bc-chip">{p.status}</span>
                  <button className="bc-btn" onClick={() => setExpanded((c) => (c === p.id ? null : p.id))}>
                    {expanded === p.id ? 'Hide members' : 'Members'}
                  </button>
                </div>
              </div>
              {expanded === p.id && <MembersPanel orgId={activeOrg.id} projectId={p.id} orgMembers={orgMembers} />}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
