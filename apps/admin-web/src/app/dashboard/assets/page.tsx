'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  acknowledgeAssetDefect,
  closeAssetDefect,
  createAsset,
  decommissionAsset,
  getAsset,
  getAssetAnalytics,
  listAssets,
  listProjects,
  mintAssetQr,
  raiseAssetDefect,
  resolveAssetDefect,
  revokeAssetQr,
  type Asset,
  type AssetAnalytics,
  type AssetDetail,
  type Project,
} from '@/lib/api';

const CATEGORIES = ['mechanical', 'electrical', 'plumbing', 'hvac', 'elevator', 'fire_safety', 'structural', 'finishes', 'other'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

function coverageChip(ok: boolean, daysLeft: number | null, label: string) {
  if (ok) return <span className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{label}: {daysLeft}d left</span>;
  return <span className="bc-chip bc-muted">{label}: expired</span>;
}

export default function AssetsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [analytics, setAnalytics] = useState<AssetAnalytics | null>(null);
  const [sel, setSel] = useState<AssetDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // new asset
  const [name, setName] = useState('');
  const [category, setCategory] = useState('hvac');
  const [location, setLocation] = useState('');
  const [warrantyStart, setWarrantyStart] = useState('');
  const [warrantyEnd, setWarrantyEnd] = useState('');
  const [dlpUntil, setDlpUntil] = useState('');
  const [commissionedAt, setCommissionedAt] = useState('');

  // new defect
  const [defectTitle, setDefectTitle] = useState('');
  const [defectSeverity, setDefectSeverity] = useState('medium');

  // QR tag (raw token shown once after minting)
  const [qrToken, setQrToken] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [as, an] = await Promise.all([
        listAssets(activeOrg.id, projectId),
        getAssetAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setAssets(as);
      setAnalytics(an);
      setError(null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSel(null); }, [load]);

  const open = useCallback(async (id: string) => {
    if (!activeOrg) return;
    try { setSel(await getAsset(activeOrg.id, id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load asset'); }
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopen?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try {
      await fn();
      await load();
      if (reopen) await open(reopen);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  async function addAsset() {
    if (!projectId || name.trim().length < 2) return;
    await run(async () => {
      await createAsset(activeOrg!.id, {
        projectId, name: name.trim(), category,
        location: location.trim() || undefined,
        commissionedAt: commissionedAt || undefined,
        warrantyStart: warrantyStart || undefined,
        warrantyEnd: warrantyEnd || undefined,
        defectLiabilityUntil: dlpUntil || undefined,
      });
      setName(''); setLocation(''); setWarrantyStart(''); setWarrantyEnd(''); setDlpUntil(''); setCommissionedAt('');
    });
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Asset &amp; warranty register</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Commissioned / handed-over assets with their warranty and defect-liability windows. Defects capture their coverage at report time.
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

      {analytics && analytics.totalAssets > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Warranty &amp; defect-liability — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.active} active · {analytics.decommissioned} decommissioned</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Under warranty</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{analytics.underWarranty}</strong>{analytics.warrantyExpiringSoon > 0 && <span className="bc-muted" style={{ fontSize: 13, color: '#8a6d1f' }}> · {analytics.warrantyExpiringSoon} expiring ≤30d</span>}</div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>In DLP</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{analytics.inDlp}</strong>{analytics.dlpExpiringSoon > 0 && <span className="bc-muted" style={{ fontSize: 13, color: '#8a6d1f' }}> · {analytics.dlpExpiringSoon} expiring ≤30d</span>}</div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Open defects</div><strong style={{ fontSize: 18, color: analytics.openDefects > 0 ? '#8a6d1f' : undefined }}>{analytics.openDefects}</strong>{analytics.openSerious > 0 && <span className="bc-muted" style={{ fontSize: 13, color: '#b23b3b' }}> · {analytics.openSerious} serious</span>}</div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Recoverable (under coverage)</div><strong style={{ fontSize: 18, color: analytics.recoverableOpenDefects > 0 ? '#1f5fa8' : undefined }}>{analytics.recoverableOpenDefects}</strong></div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Register + list */}
        <div>
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginTop: 0 }}>Register an asset</h3>
            <input className="bc-input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <select className="bc-input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input className="bc-input" placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <label className="bc-muted" style={{ fontSize: 12 }}>Commissioned<input className="bc-input" type="date" value={commissionedAt} onChange={(e) => setCommissionedAt(e.target.value)} /></label>
              <label className="bc-muted" style={{ fontSize: 12 }}>Warranty start<input className="bc-input" type="date" value={warrantyStart} onChange={(e) => setWarrantyStart(e.target.value)} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <label className="bc-muted" style={{ fontSize: 12 }}>Warranty end<input className="bc-input" type="date" value={warrantyEnd} onChange={(e) => setWarrantyEnd(e.target.value)} /></label>
              <label className="bc-muted" style={{ fontSize: 12 }}>DLP until<input className="bc-input" type="date" value={dlpUntil} onChange={(e) => setDlpUntil(e.target.value)} /></label>
            </div>
            <button className="bc-btn" style={{ marginTop: 10 }} disabled={busy} onClick={addAsset}>Register</button>
          </div>

          <div className="bc-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                  <th style={{ padding: '8px 10px' }}>Tag</th><th style={{ padding: '8px 10px' }}>Name</th><th style={{ padding: '8px 10px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {assets.length === 0
                  ? <tr><td colSpan={3} className="bc-muted" style={{ padding: 10 }}>No assets on this project.</td></tr>
                  : assets.map((a) => (
                    <tr key={a.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', cursor: 'pointer', background: sel?.asset.id === a.id ? 'rgba(0,0,0,0.03)' : undefined }} onClick={() => open(a.id)}>
                      <td style={{ padding: '8px 10px' }}>{a.tag}</td>
                      <td style={{ padding: '8px 10px' }}>{a.name}</td>
                      <td style={{ padding: '8px 10px' }}><span className="bc-chip">{a.status}</span></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail */}
        <div>
          {!sel ? <p className="bc-muted">Select an asset to see its warranty coverage and defects.</p> : (
            <div className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                <div>
                  <h3 style={{ margin: 0 }}>{sel.asset.tag} · {sel.asset.name}</h3>
                  <div className="bc-muted" style={{ fontSize: 13 }}>{sel.asset.category}{sel.asset.location ? ` · ${sel.asset.location}` : ''}</div>
                </div>
                {sel.asset.status === 'active' && (
                  <button className="bc-btn" disabled={busy} onClick={() => run(() => decommissionAsset(activeOrg.id, sel.asset.id, sel.asset.version), sel.asset.id)}>Decommission</button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {coverageChip(sel.coverage.within_warranty_now, sel.coverage.warranty_days_left, 'Warranty')}
                {coverageChip(sel.coverage.within_dlp_now, sel.coverage.dlp_days_left, 'DLP')}
              </div>

              {/* QR tag */}
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13 }}>QR tag</strong>
                  <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(async () => { const r = await mintAssetQr(activeOrg.id, sel.asset.id); setQrToken(r.token); })}>Mint / rotate</button>
                  <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => { setQrToken(null); void run(() => revokeAssetQr(activeOrg.id, sel.asset.id)); }}>Revoke</button>
                </div>
                {qrToken && (
                  <div className="bc-card" style={{ borderLeft: '4px solid #8a6d1f', marginTop: 8 }}>
                    <div style={{ fontSize: 12 }} className="bc-muted">Public status URL — shown once. Encode this in the printed QR sticker (no login needed to open).</div>
                    <code style={{ display: 'block', wordBreak: 'break-all', padding: 6 }}>/api/v1/public/assets/{qrToken}</code>
                  </div>
                )}
              </div>

              <div style={{ margin: '16px 0', borderTop: '1px solid rgba(0,0,0,0.08)' }} />
              <h4 style={{ margin: '0 0 8px' }}>Raise a defect</h4>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="bc-input" placeholder="What is wrong?" value={defectTitle} onChange={(e) => setDefectTitle(e.target.value)} />
                <select className="bc-input" style={{ width: 120 }} value={defectSeverity} onChange={(e) => setDefectSeverity(e.target.value)}>
                  {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button className="bc-btn" disabled={busy || defectTitle.trim().length < 2 || sel.asset.status !== 'active'} onClick={() => run(async () => {
                  await raiseAssetDefect(activeOrg.id, sel.asset.id, { title: defectTitle.trim(), severity: defectSeverity });
                  setDefectTitle('');
                }, sel.asset.id)}>Raise</button>
              </div>

              <div style={{ marginTop: 12 }}>
                {sel.defects.length === 0 ? <p className="bc-muted">No defects.</p> : sel.defects.map((d) => (
                  <div key={d.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '10px 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <div>
                        <strong>{d.title}</strong>{' '}
                        <span className="bc-chip">{d.severity}</span> <span className="bc-chip">{d.status}</span>
                        <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                          at report: {d.within_warranty ? 'in warranty' : 'out of warranty'} · {d.within_dlp ? 'in DLP' : 'out of DLP'}
                          {d.resolution ? ` · ${d.resolution}` : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'start' }}>
                        {d.status === 'open' && <button className="bc-btn" disabled={busy} onClick={() => run(() => acknowledgeAssetDefect(activeOrg.id, d.id, d.version), sel.asset.id)}>Ack</button>}
                        {(d.status === 'open' || d.status === 'acknowledged') && <button className="bc-btn" disabled={busy} onClick={() => run(async () => {
                          const r = window.prompt('Resolution');
                          if (r && r.trim()) await resolveAssetDefect(activeOrg.id, d.id, d.version, r.trim());
                        }, sel.asset.id)}>Resolve</button>}
                        {d.status === 'resolved' && <button className="bc-btn" disabled={busy} title="Must be a different person from the resolver" onClick={() => run(() => closeAssetDefect(activeOrg.id, d.id, d.version), sel.asset.id)}>Verify &amp; close</button>}
                      </div>
                    </div>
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
