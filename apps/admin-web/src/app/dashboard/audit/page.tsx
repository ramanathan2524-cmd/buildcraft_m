'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getAuditFacets, listAudit, type AuditEntry, type AuditFacets } from '@/lib/api';

const PAGE = 50;

function actorLabel(e: AuditEntry): string {
  return e.actor_name || e.actor_email || (e.actor_id ? e.actor_id.slice(0, 8) : 'system');
}

export default function AuditPage() {
  const { activeOrg } = useOrg();
  const [facets, setFacets] = useState<AuditFacets>({ resourceTypes: [], actions: [] });
  const [resourceType, setResourceType] = useState('');
  const [action, setAction] = useState('');
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    getAuditFacets(activeOrg.id).then(setFacets).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const page = await listAudit(activeOrg.id, {
        resourceType: resourceType || undefined,
        action: action || undefined,
        since: since ? new Date(since).toISOString() : undefined,
        until: until ? new Date(until).toISOString() : undefined,
        limit: PAGE,
        offset,
      });
      setItems(page.items);
      setHasMore(page.hasMore);
    } catch (e) {
      // A user without audit:read gets 403 here.
      setError(e instanceof Error ? e.message : 'Failed to load the audit log (needs audit:read)');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, resourceType, action, since, until, offset]);

  useEffect(() => { void load(); }, [load]);

  // Any filter change resets to the first page.
  function onFilter<T>(setter: (v: T) => void) {
    return (v: T) => { setOffset(0); setter(v); };
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Audit log — {activeOrg.name}</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        An append-only record of who did what, written inside each operation&rsquo;s transaction. Read-only.
      </p>

      <div className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <label className="bc-label" htmlFor="art">Resource</label>
          <select id="art" className="bc-input" value={resourceType} onChange={(e) => onFilter(setResourceType)(e.target.value)}>
            <option value="">All</option>
            {facets.resourceTypes.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label className="bc-label" htmlFor="aac">Action family</label>
          <select id="aac" className="bc-input" value={action} onChange={(e) => onFilter(setAction)(e.target.value)}>
            <option value="">All</option>
            {facets.actions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div>
          <label className="bc-label" htmlFor="asn">From</label>
          <input id="asn" className="bc-input" type="date" value={since} onChange={(e) => onFilter(setSince)(e.target.value)} />
        </div>
        <div>
          <label className="bc-label" htmlFor="aun">To</label>
          <input id="aun" className="bc-input" type="date" value={until} onChange={(e) => onFilter(setUntil)(e.target.value)} />
        </div>
        {(resourceType || action || since || until) && (
          <button className="bc-btn" onClick={() => { setOffset(0); setResourceType(''); setAction(''); setSince(''); setUntil(''); }}>Clear</button>
        )}
      </div>

      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
              <th style={{ padding: '10px 12px' }}>When</th>
              <th style={{ padding: '10px 12px' }}>Actor</th>
              <th style={{ padding: '10px 12px' }}>Action</th>
              <th style={{ padding: '10px 12px' }}>Resource</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} style={{ padding: 12 }} className="bc-muted">Loading…</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: 12 }} className="bc-muted">No audit entries match.</td></tr>
            ) : items.map((e) => {
              const hasDetail = e.before != null || e.after != null;
              return (
                <Fragment key={e.id}>
                  <tr
                    style={{ borderTop: '1px solid rgba(0,0,0,0.06)', cursor: hasDetail ? 'pointer' : 'default' }}
                    onClick={() => hasDetail && setExpanded(expanded === e.id ? null : e.id)}
                  >
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }} title={e.created_at}>{new Date(e.created_at).toLocaleString()}</td>
                    <td style={{ padding: '10px 12px' }}>{actorLabel(e)}</td>
                    <td style={{ padding: '10px 12px' }}><span className="bc-chip">{e.action}</span></td>
                    <td style={{ padding: '10px 12px' }} className="bc-muted">
                      {e.resource_type}{e.resource_id ? ` · ${e.resource_id.slice(0, 8)}` : ''}{hasDetail ? (expanded === e.id ? ' ▾' : ' ▸') : ''}
                    </td>
                  </tr>
                  {expanded === e.id && hasDetail && (
                    <tr style={{ background: 'rgba(0,0,0,0.02)' }}>
                      <td colSpan={4} style={{ padding: 12 }}>
                        <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {JSON.stringify({ before: e.before, after: e.after }, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12 }}>
        <button className="bc-btn" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>← Newer</button>
        <span className="bc-muted" style={{ fontSize: 13 }}>Showing {offset + 1}–{offset + items.length}</span>
        <button className="bc-btn" disabled={!hasMore || loading} onClick={() => setOffset(offset + PAGE)}>Older →</button>
      </div>
    </section>
  );
}
