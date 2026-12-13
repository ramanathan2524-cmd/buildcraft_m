'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  acceptHandover,
  addHandoverItem,
  createHandover,
  createHandoverShare,
  getHandover,
  getHandoverAnalytics,
  issueHandover,
  listAssets,
  listHandover,
  listProjects,
  rejectHandover,
  removeHandoverItem,
  reopenHandover,
  revokeHandoverShare,
  type Asset,
  type HandoverAnalytics,
  type HandoverDetail,
  type HandoverPackage,
  type Project,
} from '@/lib/api';

const STATUS_COLOR: Record<string, string> = {
  draft: 'rgba(0,0,0,0.08)', issued: '#2d6cdf', accepted: '#1f7a4d', rejected: '#b23b3b',
};

function StatusChip({ status }: { status: string }) {
  const bg = STATUS_COLOR[status] ?? 'rgba(0,0,0,0.08)';
  const fg = status === 'draft' ? 'var(--bc-text)' : '#fff';
  return <span className="bc-chip" style={{ background: bg, color: fg }}>{status}</span>;
}

export default function HandoverPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [packages, setPackages] = useState<HandoverPackage[]>([]);
  const [analytics, setAnalytics] = useState<HandoverAnalytics | null>(null);
  const [sel, setSel] = useState<HandoverDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [itemType, setItemType] = useState('asset');
  const [itemAsset, setItemAsset] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [shareLink, setShareLink] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  useEffect(() => {
    if (!activeOrg || !projectId) return;
    listAssets(activeOrg.id, projectId).then((a) => { setAssets(a); setItemAsset((c) => c || a[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg, projectId]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [pkgs, an] = await Promise.all([
        listHandover(activeOrg.id, projectId),
        getHandoverAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setPackages(pkgs);
      setAnalytics(an);
      setError(null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSel(null); }, [load]);

  const open = useCallback(async (id: string) => {
    if (!activeOrg) return;
    try { setSel(await getHandover(activeOrg.id, id)); setShareLink(null); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load package'); }
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopenId?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); if (reopenId) await open(reopenId); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;
  const pkg = sel?.package;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Handover packages</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Assemble the assets, documents and notes a client receives at project close, then issue for the client to accept.
        Issued packages are frozen; acceptance is signed off by someone other than whoever issued it.
      </p>

      <div className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <label className="bc-label" htmlFor="proj">Project</label>
          <select id="proj" className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {error && <p className="bc-error">{error}</p>}

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Closeout readiness — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} package{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>In preparation</div><strong style={{ fontSize: 18 }}>{analytics.inPreparation}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Awaiting client</div><strong style={{ fontSize: 18, color: analytics.awaitingAcceptance > 0 ? '#8a6d1f' : undefined }}>{analytics.awaitingAcceptance}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Accepted</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{analytics.accepted}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Rejected</div><strong style={{ fontSize: 18, color: analytics.rejected > 0 ? '#b23b3b' : undefined }}>{analytics.rejected}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Acceptance rate</div><strong style={{ fontSize: 18 }}>{analytics.acceptanceRate === null ? '—' : `${analytics.acceptanceRate}%`}</strong></div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Create + list */}
        <div>
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginTop: 0 }}>New package</h3>
            <input className="bc-input" placeholder="Title (e.g. O&M Handover — Phase 1)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <button className="bc-btn" style={{ marginTop: 10 }} disabled={busy || !projectId || title.trim().length < 2} onClick={() => run(async () => {
              await createHandover(activeOrg.id, { projectId, title: title.trim() });
              setTitle('');
            })}>Create draft</button>
          </div>

          <div className="bc-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                  <th style={{ padding: '8px 10px' }}>Code</th><th style={{ padding: '8px 10px' }}>Title</th><th style={{ padding: '8px 10px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {packages.length === 0
                  ? <tr><td colSpan={3} className="bc-muted" style={{ padding: 10 }}>No packages on this project.</td></tr>
                  : packages.map((p) => (
                    <tr key={p.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', cursor: 'pointer', background: sel?.package.id === p.id ? 'rgba(0,0,0,0.03)' : undefined }} onClick={() => open(p.id)}>
                      <td style={{ padding: '8px 10px' }}>{p.code}</td>
                      <td style={{ padding: '8px 10px' }}>{p.title}</td>
                      <td style={{ padding: '8px 10px' }}><StatusChip status={p.status} /></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail */}
        <div>
          {!pkg ? <p className="bc-muted">Select a package to assemble and issue it.</p> : (
            <div className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0 }}>{pkg.code} · {pkg.title}</h3>
                  <div style={{ marginTop: 4 }}><StatusChip status={pkg.status} /></div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {pkg.status === 'draft' && <button className="bc-btn" disabled={busy} onClick={() => run(() => issueHandover(activeOrg.id, pkg.id, pkg.version), pkg.id)}>Issue</button>}
                  {pkg.status === 'issued' && <button className="bc-btn" disabled={busy} title="A different person from the issuer" onClick={() => run(() => acceptHandover(activeOrg.id, pkg.id, pkg.version), pkg.id)}>Accept</button>}
                  {pkg.status === 'issued' && <button className="bc-btn" disabled={busy} style={{ background: 'var(--bc-secondary)' }} onClick={() => run(async () => {
                    const reason = window.prompt('Reason for rejection');
                    if (reason && reason.trim()) await rejectHandover(activeOrg.id, pkg.id, pkg.version, reason.trim());
                  }, pkg.id)}>Reject</button>}
                  {pkg.status === 'issued' && <button className="bc-btn" disabled={busy} style={{ background: 'var(--bc-secondary)' }} onClick={() => run(async () => {
                    const { token } = await createHandoverShare(activeOrg.id, pkg.id);
                    setShareLink(`${window.location.origin}/public/handover/${token}`);
                  }, pkg.id)}>Share link</button>}
                  {pkg.status === 'rejected' && <button className="bc-btn" disabled={busy} onClick={() => run(() => reopenHandover(activeOrg.id, pkg.id, pkg.version), pkg.id)}>Reopen</button>}
                </div>
              </div>

              {shareLink && (
                <div className="bc-card" style={{ marginTop: 8, background: 'rgba(0,0,0,0.03)' }}>
                  <div className="bc-label">Client share link (shown once — copy it now)</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="bc-input" readOnly value={shareLink} onFocus={(e) => e.currentTarget.select()} />
                    <button className="bc-btn" onClick={() => navigator.clipboard?.writeText(shareLink)}>Copy</button>
                    <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(async () => { await revokeHandoverShare(activeOrg.id, pkg.id); setShareLink(null); }, pkg.id)}>Revoke</button>
                  </div>
                  <p className="bc-muted" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>
                    Anyone with this link can view and accept/reject the package (valid 14 days). It resolves to this package only.
                  </p>
                </div>
              )}

              {pkg.status === 'rejected' && pkg.rejection_reason && (
                <p className="bc-error" style={{ marginTop: 8 }}>Rejected: {pkg.rejection_reason}</p>
              )}
              {pkg.signed_by_name && pkg.status !== 'issued' && pkg.status !== 'draft' && (
                <p className="bc-muted" style={{ marginTop: 8, fontSize: 13 }}>Signed off by {pkg.signed_by_name}.</p>
              )}

              {pkg.status === 'draft' && (
                <>
                  <div style={{ margin: '16px 0', borderTop: '1px solid rgba(0,0,0,0.08)' }} />
                  <h4 style={{ margin: '0 0 8px' }}>Add an item</h4>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select className="bc-input" style={{ width: 120 }} value={itemType} onChange={(e) => setItemType(e.target.value)}>
                      {['asset', 'drawing', 'submittal', 'document', 'note'].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    {itemType === 'asset'
                      ? <select className="bc-input" style={{ flex: 1 }} value={itemAsset} onChange={(e) => setItemAsset(e.target.value)}>
                          {assets.length === 0 && <option value="">No assets</option>}
                          {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} · {a.name}</option>)}
                        </select>
                      : <input className="bc-input" style={{ flex: 1 }} placeholder="Title" value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} />}
                    <button className="bc-btn" disabled={busy || (itemType === 'asset' ? !itemAsset : itemTitle.trim().length < 1)} onClick={() => run(async () => {
                      if (itemType === 'asset') {
                        const a = assets.find((x) => x.id === itemAsset);
                        await addHandoverItem(activeOrg.id, pkg.id, { itemType: 'asset', refId: itemAsset, title: a ? `${a.tag} · ${a.name}` : 'Asset' });
                      } else {
                        await addHandoverItem(activeOrg.id, pkg.id, { itemType, title: itemTitle.trim() });
                        setItemTitle('');
                      }
                    }, pkg.id)}>Add</button>
                  </div>
                </>
              )}

              <div style={{ marginTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Contents ({sel.items.length})</h4>
                {sel.items.length === 0 ? <p className="bc-muted">No items yet.</p> : sel.items.map((it) => (
                  <div key={it.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '8px 0', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <div><span className="bc-chip">{it.item_type}</span> {it.title}</div>
                    {pkg.status === 'draft' && <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => removeHandoverItem(activeOrg.id, pkg.id, it.id), pkg.id)}>Remove</button>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
