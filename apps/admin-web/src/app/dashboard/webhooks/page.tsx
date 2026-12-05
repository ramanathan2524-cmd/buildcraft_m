'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createWebhook,
  deleteWebhook,
  dispatchWebhooks,
  getWebhook,
  listWebhooks,
  pingWebhook,
  redeliverWebhook,
  rotateWebhookSecret,
  updateWebhook,
  type WebhookDelivery,
  type WebhookEndpoint,
} from '@/lib/api';

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString() : '—';
}

const STATUS_COLOR: Record<string, string> = {
  success: '#1f7a4d',
  pending: '#8a6d1f',
  failed: '#b23b3b',
  exhausted: '#b23b3b',
};

export default function WebhooksPage() {
  const { activeOrg } = useOrg();
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create form
  const [url, setUrl] = useState('');
  const [desc, setDesc] = useState('');
  const [events, setEvents] = useState('');

  // expanded deliveries
  const [openId, setOpenId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try { setEndpoints(await listWebhooks(activeOrg.id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (!activeOrg) return;
    setBusy(true); setNote(null);
    try { await fn(); await load(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  const loadDeliveries = useCallback(async (id: string, status: string) => {
    if (!activeOrg) return;
    try { setDeliveries((await getWebhook(activeOrg.id, id, status || undefined)).deliveries); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load deliveries'); }
  }, [activeOrg]);

  async function toggleOpen(id: string) {
    if (openId === id) { setOpenId(null); return; }
    setStatusFilter('');
    await loadDeliveries(id, '');
    setOpenId(id);
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 16 }}>
        <div>
          <h1 style={{ marginTop: 0 }}>Webhooks</h1>
          <p className="bc-muted" style={{ marginTop: 0 }}>
            Subscribe external systems to this org&apos;s events. Each delivery is signed with an HMAC-SHA256 header
            (<code>X-BuildCraft-Signature</code>). Dispatch runs on the scheduled-jobs cadence; you can also run it now.
          </p>
        </div>
        <button className="bc-btn" disabled={busy} onClick={() => run(async () => {
          const r = await dispatchWebhooks(activeOrg.id);
          setNote(`Dispatch: ${r.fannedOut} queued · ${r.attempted} attempted · ${r.succeeded} ok · ${r.failed} retrying · ${r.exhausted} exhausted.`);
        })}>Dispatch now</button>
      </div>

      {error && <p className="bc-error">{error}</p>}
      {note && <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{note}</p>}

      {secret && (
        <div className="bc-card" style={{ borderLeft: '4px solid #8a6d1f', marginBottom: 16 }}>
          <div style={{ fontWeight: 700 }}>Signing secret — shown once</div>
          <p className="bc-muted" style={{ fontSize: 13, margin: '4px 0' }}>
            Store this now; it is never displayed again. Rotate it if lost.
          </p>
          <code style={{ display: 'block', wordBreak: 'break-all', padding: 8, background: 'rgba(0,0,0,0.05)', borderRadius: 6 }}>{secret}</code>
          <button className="bc-btn" style={{ marginTop: 8 }} onClick={() => { void navigator.clipboard?.writeText(secret); }}>Copy</button>
          <button className="bc-btn" style={{ marginTop: 8, marginLeft: 8, background: 'var(--bc-secondary)' }} onClick={() => setSecret(null)}>Dismiss</button>
        </div>
      )}

      {/* Create */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Add endpoint</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <input className="bc-input" placeholder="https://example.com/webhooks/buildcraft" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Event filter, comma-separated (e.g. asset.create, handover.issue) — blank = all" value={events} onChange={(e) => setEvents(e.target.value)} disabled={busy} />
          <div>
            <button className="bc-btn" disabled={busy || !url.trim()} onClick={() => run(async () => {
              const eventTypes = events.split(',').map((s) => s.trim()).filter(Boolean);
              const created = await createWebhook(activeOrg.id, { url: url.trim(), description: desc.trim() || undefined, eventTypes: eventTypes.length ? eventTypes : undefined });
              setSecret(created.secret);
              setUrl(''); setDesc(''); setEvents('');
            })}>Create</button>
          </div>
        </div>
      </div>

      {/* List */}
      <div style={{ display: 'grid', gap: 12 }}>
        {endpoints.length === 0 && <p className="bc-muted">No endpoints yet.</p>}
        {endpoints.map((e) => (
          <div key={e.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, wordBreak: 'break-all' }}>
                  {e.url}{' '}
                  <span className="bc-chip" style={{ background: e.enabled ? '#1f7a4d' : 'rgba(0,0,0,0.08)', color: e.enabled ? '#fff' : 'var(--bc-text)' }}>{e.enabled ? 'enabled' : 'paused'}</span>
                </div>
                {e.description && <div className="bc-muted" style={{ fontSize: 13 }}>{e.description}</div>}
                <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {e.event_types.length ? `events: ${e.event_types.join(', ')}` : 'all events'} · secret {e.secret_hint}
                  {' · '}last delivery {fmt(e.last_delivery_at)}
                  {e.consecutive_failures > 0 ? ` · ${e.consecutive_failures} consecutive failure(s)` : ''}
                </div>
                {e.disabled_reason && <div className="bc-error" style={{ fontSize: 12, marginTop: 4 }}>{e.disabled_reason}</div>}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'end' }}>
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void toggleOpen(e.id)}>{openId === e.id ? 'Hide' : 'Deliveries'}</button>
                {e.enabled
                  ? <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => updateWebhook(activeOrg.id, e.id, e.version, { enabled: false }))}>Pause</button>
                  : <button className="bc-btn" disabled={busy} onClick={() => run(() => updateWebhook(activeOrg.id, e.id, e.version, { enabled: true }))}>Enable</button>}
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(async () => {
                  const r = await pingWebhook(activeOrg.id, e.id);
                  setNote(r.ok ? `Ping delivered (HTTP ${r.statusCode}).` : `Ping failed: ${r.error ?? 'no response'}.`);
                })}>Ping</button>
                <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(async () => { const r = await rotateWebhookSecret(activeOrg.id, e.id); setSecret(r.secret); })}>Rotate secret</button>
                <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => { if (confirm('Delete this endpoint and its delivery history?')) void run(() => deleteWebhook(activeOrg.id, e.id)); }}>Delete</button>
              </div>
            </div>

            {openId === e.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 8 }}>
                <label className="bc-muted" style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
                  Filter status
                  <select className="bc-input" value={statusFilter} disabled={busy}
                    onChange={(ev) => { const v = ev.target.value; setStatusFilter(v); void loadDeliveries(e.id, v); }}>
                    <option value="">All</option>
                    <option value="pending">Pending</option>
                    <option value="success">Success</option>
                    <option value="failed">Failed</option>
                    <option value="exhausted">Exhausted</option>
                  </select>
                </label>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                      <th style={{ padding: '6px 8px' }}>Event</th><th style={{ padding: '6px 8px' }}>Status</th>
                      <th style={{ padding: '6px 8px' }}>Attempts</th><th style={{ padding: '6px 8px' }}>Last</th>
                      <th style={{ padding: '6px 8px' }}>Detail</th><th style={{ padding: '6px 8px' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.length === 0
                      ? <tr><td colSpan={6} className="bc-muted" style={{ padding: 8 }}>{statusFilter ? `No ${statusFilter} deliveries.` : 'No deliveries yet.'}</td></tr>
                      : deliveries.map((d) => (
                        <tr key={d.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                          <td style={{ padding: '6px 8px' }}>{d.event_type}</td>
                          <td style={{ padding: '6px 8px' }}><span className="bc-chip" style={{ background: STATUS_COLOR[d.status] ?? '#666', color: '#fff' }}>{d.status}</span></td>
                          <td style={{ padding: '6px 8px' }}>{d.attempts}</td>
                          <td style={{ padding: '6px 8px' }}>{fmt(d.delivered_at ?? d.next_attempt_at)}</td>
                          <td style={{ padding: '6px 8px' }} className="bc-muted">{d.last_error ?? (d.last_status_code ? `HTTP ${d.last_status_code}` : '—')}</td>
                          <td style={{ padding: '6px 8px' }}>
                            {d.status !== 'pending' && openId && (
                              <button className="bc-btn" style={{ background: 'var(--bc-secondary)', fontSize: 12, padding: '2px 8px' }} disabled={busy}
                                onClick={() => run(async () => {
                                  await redeliverWebhook(activeOrg.id, openId, d.id);
                                  await loadDeliveries(openId, statusFilter);
                                })}>Redeliver</button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
