'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  convertProposal,
  createProposal,
  decideProposal,
  getProposal,
  getProposalAnalytics,
  listProjects,
  listProposals,
  replaceProposalItems,
  reviseProposal,
  revokeProposalShare,
  sendProposal,
  shareProposal,
  type Project,
  type Proposal,
  type ProposalItem,
  type ProposalPipelineAnalytics,
} from '@/lib/api';

const STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'withdrawn'] as const;
const STATUS_COLOR: Record<string, string> = {
  draft: '#666', sent: '#1f5fa8', accepted: '#1f7a4d', rejected: '#b23b3b', withdrawn: 'rgba(0,0,0,0.4)',
};

interface Row { description: string; unit: string; quantity: string; rate: string }

function money(v: string | number) {
  return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function ProposalsPage() {
  const { activeOrg } = useOrg();
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [analytics, setAnalytics] = useState<ProposalPipelineAnalytics | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create
  const [title, setTitle] = useState('');
  const [client, setClient] = useState('');
  const [tax, setTax] = useState('');

  // detail
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ proposal: Proposal; items: ProposalItem[]; isExpired: boolean } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);

  // convert → estimate
  const [projects, setProjects] = useState<Project[]>([]);
  const [convertProjectId, setConvertProjectId] = useState('');

  // client share link (shown once on mint)
  const [shareLink, setShareLink] = useState<{ id: string; url: string } | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [ps, an] = await Promise.all([
        listProposals(activeOrg.id, filter ? { status: filter } : undefined),
        getProposalAnalytics(activeOrg.id).catch(() => null),
      ]);
      setProposals(ps);
      setAnalytics(an);
      setError(null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, filter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then(setProjects).catch(() => setProjects([]));
  }, [activeOrg]);

  const refreshDetail = useCallback(async (id: string) => {
    if (!activeOrg) return;
    const d = await getProposal(activeOrg.id, id);
    setDetail(d);
    setRows(d.items.map((i) => ({ description: i.description, unit: i.unit, quantity: i.quantity, rate: i.rate })));
  }, [activeOrg]);

  async function run(fn: () => Promise<unknown>, reopen?: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await fn(); await load(); if (reopen) await refreshDetail(reopen); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  }

  async function openProposal(id: string) {
    if (openId === id) { setOpenId(null); setDetail(null); setShareLink(null); return; }
    try { await refreshDetail(id); setOpenId(id); setShareLink(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }

  async function share(id: string) {
    if (!activeOrg) return;
    setBusy(true);
    try {
      const { token } = await shareProposal(activeOrg.id, id);
      setShareLink({ id, url: `${window.location.origin}/public/proposals/${token}` });
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not mint a link'); }
    finally { setBusy(false); }
  }

  async function revokeShare(id: string) {
    if (!activeOrg) return;
    setBusy(true);
    try { await revokeProposalShare(activeOrg.id, id); if (shareLink?.id === id) setShareLink(null); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke the link'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const isDraft = detail?.proposal.status === 'draft';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Proposals</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>Priced quotations — draft line items, send, then record accept/reject. Items freeze once sent.</p>
      {error && <p className="bc-error">{error}</p>}

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Sales pipeline — organization-wide</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} proposal{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Open value (draft + sent)</div><strong style={{ fontSize: 18, color: '#1f5fa8' }}>{money(analytics.openValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Won value</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{money(analytics.wonValue)}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Win rate</div><strong style={{ fontSize: 18 }}>{analytics.winRate === null ? '—' : `${analytics.winRate}%`}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Expired &amp; open</div><strong style={{ fontSize: 18, color: analytics.expiredOpen > 0 ? '#b23b3b' : undefined }}>{analytics.expiredOpen}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.accepted} won · {analytics.byStatus.sent} sent · {analytics.byStatus.draft} draft · {analytics.byStatus.rejected} lost · {analytics.byStatus.withdrawn} withdrawn</div></div>
          </div>
        </div>
      )}

      {/* Create */}
      <div className="bc-card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>New proposal</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input className="bc-input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Client" value={client} onChange={(e) => setClient(e.target.value)} disabled={busy} />
          <input className="bc-input" type="number" min={0} placeholder="Tax %" value={tax} onChange={(e) => setTax(e.target.value)} disabled={busy} style={{ width: 100 }} />
          <button className="bc-btn" disabled={busy || !title.trim()} onClick={() => run(async () => {
            await createProposal(activeOrg.id, { title: title.trim(), clientName: client.trim() || undefined, taxPercent: tax ? Number(tax) : undefined });
            setTitle(''); setClient(''); setTax('');
          })}>Create draft</button>
        </div>
      </div>

      {/* Filter */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="bc-chip" style={{ cursor: 'pointer', background: filter === '' ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === '' ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter('')}>all</button>
        {STATUSES.map((s) => (
          <button key={s} className="bc-chip" style={{ cursor: 'pointer', background: filter === s ? 'var(--bc-primary)' : 'rgba(0,0,0,0.06)', color: filter === s ? '#fff' : 'var(--bc-text)' }} onClick={() => setFilter(s)}>{s}</button>
        ))}
      </div>

      {/* List */}
      <div style={{ display: 'grid', gap: 10 }}>
        {proposals.length === 0 && <p className="bc-muted">No proposals.</p>}
        {proposals.map((p) => (
          <div key={p.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  <span className="bc-muted" style={{ fontWeight: 400 }}>{p.number}</span> {p.title}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="bc-chip" style={{ background: STATUS_COLOR[p.status], color: '#fff' }}>{p.status}</span>
                  {p.client_name && <span className="bc-muted" style={{ fontSize: 13 }}>{p.client_name}</span>}
                  <span className="bc-muted" style={{ fontSize: 13 }}>· total {money(p.total)} {p.currency}</span>
                </div>
              </div>
              <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void openProposal(p.id)}>{openId === p.id ? 'Close' : 'Open'}</button>
            </div>

            {openId === p.id && detail && detail.proposal.id === p.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 10 }}>
                {detail.isExpired && <p className="bc-chip" style={{ background: '#b23b3b', color: '#fff', display: 'inline-block' }}>Past validity</p>}

                {/* Items */}
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 8 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                      <th style={{ padding: '6px 8px' }}>Description</th><th style={{ padding: '6px 8px' }}>Unit</th>
                      <th style={{ padding: '6px 8px' }}>Qty</th><th style={{ padding: '6px 8px' }}>Rate</th>
                      <th style={{ padding: '6px 8px' }}>Amount</th>{isDraft && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {(isDraft ? rows : detail.items).map((it, i) => (
                      <tr key={i} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                        {isDraft ? (
                          <>
                            <td style={{ padding: 4 }}><input className="bc-input" value={rows[i].description} onChange={(e) => setRows(rows.map((r, j) => j === i ? { ...r, description: e.target.value } : r))} /></td>
                            <td style={{ padding: 4 }}><input className="bc-input" style={{ width: 60 }} value={rows[i].unit} onChange={(e) => setRows(rows.map((r, j) => j === i ? { ...r, unit: e.target.value } : r))} /></td>
                            <td style={{ padding: 4 }}><input className="bc-input" style={{ width: 80 }} type="number" value={rows[i].quantity} onChange={(e) => setRows(rows.map((r, j) => j === i ? { ...r, quantity: e.target.value } : r))} /></td>
                            <td style={{ padding: 4 }}><input className="bc-input" style={{ width: 100 }} type="number" value={rows[i].rate} onChange={(e) => setRows(rows.map((r, j) => j === i ? { ...r, rate: e.target.value } : r))} /></td>
                            <td style={{ padding: '6px 8px' }}>{money((Number(rows[i].quantity) || 0) * (Number(rows[i].rate) || 0))}</td>
                            <td style={{ padding: 4 }}><button className="bc-btn" style={{ background: '#b23b3b' }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button></td>
                          </>
                        ) : (
                          <>
                            <td style={{ padding: '6px 8px' }}>{(it as ProposalItem).description}</td>
                            <td style={{ padding: '6px 8px' }}>{(it as ProposalItem).unit}</td>
                            <td style={{ padding: '6px 8px' }}>{money((it as ProposalItem).quantity)}</td>
                            <td style={{ padding: '6px 8px' }}>{money((it as ProposalItem).rate)}</td>
                            <td style={{ padding: '6px 8px' }}>{money((it as ProposalItem).amount)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>

                {isDraft && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} onClick={() => setRows([...rows, { description: '', unit: 'nos', quantity: '1', rate: '0' }])}>Add row</button>
                    <button className="bc-btn" disabled={busy} onClick={() => run(
                      () => replaceProposalItems(activeOrg.id, p.id, detail.proposal.version, rows.filter((r) => r.description.trim()).map((r) => ({ description: r.description.trim(), unit: r.unit || 'nos', quantity: Number(r.quantity) || 0, rate: Number(r.rate) || 0 }))),
                      p.id,
                    )}>Save items</button>
                  </div>
                )}

                <div className="bc-muted" style={{ fontSize: 13, marginBottom: 8 }}>
                  subtotal {money(detail.proposal.subtotal)} · tax ({money(detail.proposal.tax_percent)}%) {money(detail.proposal.tax_amount)} · <strong>total {money(detail.proposal.total)} {detail.proposal.currency}</strong>
                </div>

                {/* Lifecycle */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {detail.proposal.status === 'draft' && <button className="bc-btn" disabled={busy} onClick={() => run(() => sendProposal(activeOrg.id, p.id, detail.proposal.version), p.id)}>Send</button>}
                  {detail.proposal.status === 'sent' && <>
                    <button className="bc-btn" style={{ background: '#1f7a4d' }} disabled={busy} onClick={() => run(() => decideProposal(activeOrg.id, p.id, detail.proposal.version, 'accept'), p.id)}>Accept</button>
                    <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => run(() => decideProposal(activeOrg.id, p.id, detail.proposal.version, 'reject'), p.id)}>Reject</button>
                    <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => decideProposal(activeOrg.id, p.id, detail.proposal.version, 'withdraw'), p.id)}>Withdraw</button>
                    <button className="bc-btn" disabled={busy} onClick={() => void share(p.id)}>Share to client</button>
                  </>}
                  {['sent', 'rejected', 'withdrawn'].includes(detail.proposal.status) && (
                    <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => run(() => reviseProposal(activeOrg.id, p.id, detail.proposal.version), p.id)}>Revise → draft</button>
                  )}
                </div>

                {/* Client share link (shown once on mint) */}
                {detail.proposal.status === 'sent' && shareLink?.id === p.id && (
                  <div style={{ marginTop: 10, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 10 }}>
                    <div className="bc-muted" style={{ fontSize: 12, marginBottom: 4 }}>Send this login-free link to the client — they can view and accept/reject it. Shown once.</div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input className="bc-input" readOnly value={shareLink.url} style={{ flex: 1 }} onFocus={(e) => e.target.select()} />
                      <button className="bc-btn" onClick={() => void navigator.clipboard?.writeText(shareLink.url)}>Copy</button>
                      <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => void revokeShare(p.id)}>Revoke</button>
                    </div>
                  </div>
                )}

                {detail.proposal.client_decided_name && (
                  <p className="bc-muted" style={{ fontSize: 12, marginTop: 6 }}>Decided online by {detail.proposal.client_decided_name}</p>
                )}

                {/* Convert → project estimate (accepted, not yet converted) */}
                {detail.proposal.status === 'accepted' && (
                  detail.proposal.converted_estimate_id ? (
                    <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff', display: 'inline-block', marginTop: 10 }}>Converted to an estimate</p>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 10 }}>
                      <span className="bc-muted" style={{ fontSize: 13 }}>Convert to a project estimate:</span>
                      <select className="bc-input" value={convertProjectId} onChange={(e) => setConvertProjectId(e.target.value)} disabled={busy}>
                        <option value="">Select project…</option>
                        {projects.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                      </select>
                      <button className="bc-btn" disabled={busy || !convertProjectId} onClick={() => run(async () => {
                        await convertProposal(activeOrg.id, p.id, detail.proposal.version, { projectId: convertProjectId });
                        setConvertProjectId('');
                      }, p.id)}>Convert</button>
                    </div>
                  )
                )}

                {detail.proposal.decision_note && <p className="bc-muted" style={{ fontSize: 12, marginTop: 6 }}>Note: {detail.proposal.decision_note}</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
