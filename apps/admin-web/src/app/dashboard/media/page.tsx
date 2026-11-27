'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getMediaDownloadUrl, listMedia, listProjects, type MediaAsset, type Project } from '@/lib/api';

export default function MediaPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [media, setMedia] = useState<MediaAsset[]>([]);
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
      setMedia(await listMedia(activeOrg.id, projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try {
      const url = await getMediaDownloadUrl(activeOrg.id, id);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Site media</h1>

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="mp">Project</label>
        <select id="mp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.length === 0 && <option value="">No projects</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <p className="bc-muted" style={{ fontSize: 12, marginBottom: 0 }}>
          Only verified (uploaded &amp; scanned) media appears here. Uploads happen from the field
          app via short-lived signed URLs to private storage; downloads use short-lived signed links.
        </p>
      </div>

      {error && <p className="bc-error">{error}</p>}

      <div style={{ display: 'grid', gap: 10 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : media.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No verified media yet.</p></div>
        ) : (
          media.map((m) => (
            <div key={m.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600 }}>{m.filename ?? m.kind}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{m.kind} · {m.content_type}</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="bc-chip">{m.status}</span>
                <button className="bc-btn" onClick={() => open(m.id)}>Open</button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
