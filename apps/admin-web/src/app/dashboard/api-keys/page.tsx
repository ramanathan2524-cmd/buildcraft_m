'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { createApiKey, listApiKeys, revokeApiKey, type ApiKey } from '@/lib/api';

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString() : '—';
}

// A few common read scopes offered as quick-add chips. Any valid resource:action
// the minter actually holds is accepted; the server enforces the subset rule.
const SUGGESTED_SCOPES = [
  'project:read',
  'task:read',
  'issue:read',
  'report:read',
  'finance:read',
  'asset:read',
  'inventory:read',
];

export default function ApiKeysPage() {
  const { activeOrg } = useOrg();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create form
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [rateLimit, setRateLimit] = useState('');
  const [cidrs, setCidrs] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try { setKeys(await listApiKeys(activeOrg.id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  function addScope(s: string) {
    const have = scopes.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    if (!have.includes(s)) setScopes([...have, s].join(' '));
  }

  function status(k: ApiKey): { label: string; color: string } {
    if (k.revoked_at) return { label: 'revoked', color: 'rgba(0,0,0,0.08)' };
    if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now()) return { label: 'expired', color: 'rgba(0,0,0,0.08)' };
    return { label: 'active', color: '#1f7a4d' };
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>API keys</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Long-lived credentials for server-to-server access. Send one as{' '}
        <code>Authorization: Bearer bck_live_…</code> — it binds this organization and is limited to the scopes you
        grant (no <code>X-Org-Id</code> needed). A key can only carry permissions you hold, and never key-management
        scopes. The secret is shown once; store it securely.
      </p>

      {error && <p className="bc-error">{error}</p>}

      {secret && (
        <div className="bc-card" style={{ borderLeft: '4px solid #8a6d1f', marginBottom: 16 }}>
          <div style={{ fontWeight: 700 }}>API key secret — shown once</div>
          <p className="bc-muted" style={{ fontSize: 13, margin: '4px 0' }}>
            Store this now; it is never displayed again. Revoke and mint a new one if lost.
          </p>
          <code style={{ display: 'block', wordBreak: 'break-all', padding: 8, background: 'rgba(0,0,0,0.05)', borderRadius: 6 }}>{secret}</code>
          <button className="bc-btn" style={{ marginTop: 8 }} onClick={() => { void navigator.clipboard?.writeText(secret); }}>Copy</button>
          <button className="bc-btn" style={{ marginTop: 8, marginLeft: 8, background: 'var(--bc-secondary)' }} onClick={() => setSecret(null)}>Dismiss</button>
        </div>
      )}

      {/* Create */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Mint a key</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <input className="bc-input" placeholder="Name (e.g. reporting-pipeline)" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Scopes, space- or comma-separated (e.g. project:read task:read)" value={scopes} onChange={(e) => setScopes(e.target.value)} disabled={busy} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {SUGGESTED_SCOPES.map((s) => (
              <button key={s} type="button" className="bc-chip" style={{ cursor: 'pointer', border: 'none' }} disabled={busy} onClick={() => addScope(s)}>+ {s}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label className="bc-muted" style={{ fontSize: 13 }}>
              Expires (optional){' '}
              <input className="bc-input" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} disabled={busy} />
            </label>
            <label className="bc-muted" style={{ fontSize: 13 }}>
              Rate limit / min (optional){' '}
              <input className="bc-input" type="number" min={1} placeholder="default 120" style={{ width: 120 }} value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} disabled={busy} />
            </label>
            <label className="bc-muted" style={{ fontSize: 13, flex: 1, minWidth: 220 }}>
              Allowed IPs / CIDRs (optional, space- or comma-separated){' '}
              <input className="bc-input" placeholder="e.g. 203.0.113.9 10.0.0.0/8" value={cidrs} onChange={(e) => setCidrs(e.target.value)} disabled={busy} />
            </label>
          </div>
          <div>
            <button className="bc-btn" disabled={busy || !name.trim() || !scopes.trim()} onClick={() => run(async () => {
              const scopeList = scopes.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
              const cidrList = cidrs.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
              const rl = Number(rateLimit);
              const created = await createApiKey(activeOrg.id, {
                name: name.trim(),
                scopes: scopeList,
                expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
                rateLimitPerMin: rateLimit.trim() && rl > 0 ? rl : undefined,
                allowedCidrs: cidrList.length ? cidrList : undefined,
              });
              setSecret(created.secret);
              setName(''); setScopes(''); setExpiresAt(''); setRateLimit(''); setCidrs('');
            })}>Mint key</button>
          </div>
        </div>
      </div>

      {/* List */}
      <div style={{ display: 'grid', gap: 12 }}>
        {keys.length === 0 && <p className="bc-muted">No API keys yet.</p>}
        {keys.map((k) => {
          const st = status(k);
          return (
            <div key={k.id} className="bc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>
                    {k.name}{' '}
                    <span className="bc-chip" style={{ background: st.color, color: st.label === 'active' ? '#fff' : 'var(--bc-text)' }}>{st.label}</span>
                  </div>
                  <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                    <code>{k.prefix}</code> · scopes: {k.scopes.join(', ') || '—'}
                  </div>
                  <div className="bc-muted" style={{ fontSize: 12, marginTop: 2 }}>
                    rate limit {k.rate_limit_per_min ?? 120}/min
                    {typeof k.used_this_min === 'number' ? ` · ${k.used_this_min} used this minute` : ''}
                    {k.allowed_cidrs && k.allowed_cidrs.length ? ` · from ${k.allowed_cidrs.join(', ')}` : ' · any IP'}
                  </div>
                  <div className="bc-muted" style={{ fontSize: 12, marginTop: 2 }}>
                    created {fmt(k.created_at)} · last used {fmt(k.last_used_at)}
                    {k.expires_at ? ` · expires ${fmt(k.expires_at)}` : ' · no expiry'}
                    {k.revoked_at ? ` · revoked ${fmt(k.revoked_at)}` : ''}
                  </div>
                </div>
                {!k.revoked_at && (
                  <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => { if (confirm(`Revoke "${k.name}"? Any integration using it will stop working immediately.`)) void run(() => revokeApiKey(activeOrg.id, k.id)); }}>Revoke</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
