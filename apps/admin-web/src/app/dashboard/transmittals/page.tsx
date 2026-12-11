'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  addTransmittalItem,
  createTransmittal,
  getTransmittal,
  getTransmittalAnalytics,
  listProjects,
  listTransmittals,
  transmittalAction,
  type Project,
  type Transmittal,
  type TransmittalAnalytics,
  type TransmittalDetail,
} from '@/lib/api';

const PURPOSES = ['for_construction', 'for_approval', 'for_review', 'for_information', 'for_record'];
const METHODS = ['email', 'portal', 'hand', 'courier', 'post'];
const ITEM_TYPES = ['drawing', 'submittal', 'ncr', 'other'];
const purposeLabel = (p: string) => p.replace(/^for_/, '').replace(/_/g, ' ');

export default function TransmittalsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [transmittals, setTransmittals] = useState<Transmittal[]>([]);
  const [analytics, setAnalytics] = useState<TransmittalAnalytics | null>(null);
  const [selected, setSelected] = useState<TransmittalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // new transmittal
  const [subject, setSubject] = useState('');
  const [toParty, setToParty] = useState('');
  const [purpose, setPurpose] = useState('for_approval');
  const [method, setMethod] = useState('portal');
  // new item
  const [itemType, setItemType] = useState('other');
  const [itemDesc, setItemDesc] = useState('');

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [ts, an] = await Promise.all([
        listTransmittals(activeOrg.id, projectId),
        getTransmittalAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setTransmittals(ts);
      setAnalytics(an);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); setSelected(null); }, [load]);

  async function open(id: string) {
    if (!activeOrg) return;
    try { setSelected(await getTransmittal(activeOrg.id, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open transmittal'); }
  }

  async function addTransmittal(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !projectId || !subject.trim() || !toParty.trim()) return;
    try {
      const t = await createTransmittal(activeOrg.id, { projectId, subject: subject.trim(), toParty: toParty.trim(), purpose, method });
      setSubject(''); setToParty('');
      await load();
      await open(t.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs transmittal:create + project membership)'); }
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !selected || !itemDesc.trim()) return;
    try {
      await addTransmittalItem(activeOrg.id, selected.transmittal.id, { itemType, description: itemDesc.trim() });
      setItemDesc('');
      await open(selected.transmittal.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (draft only; typed items need a document id)'); }
  }

  async function act(t: Transmittal, action: 'issue' | 'acknowledge') {
    if (!activeOrg) return;
    try { await transmittalAction(activeOrg.id, t.id, action, t.version); await load(); if (selected?.transmittal.id === t.id) await open(t.id); }
    catch (err) { setError(err instanceof Error ? err.message : `Failed to ${action}`); await load(); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const isDraft = selected?.transmittal.status === 'draft';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Transmittals — document control</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="tp">Project</label>
        <select id="tp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {analytics && analytics.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <strong>Document control — this project</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{analytics.total} transmittal{analytics.total === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 10 }}>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Awaiting acknowledgement</div><strong style={{ fontSize: 18, color: analytics.awaitingAck > 0 ? '#8a6d1f' : undefined }}>{analytics.awaitingAck}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Stale (&gt;7 days)</div><strong style={{ fontSize: 18, color: analytics.staleAwaitingAck > 0 ? '#b23b3b' : undefined }}>{analytics.staleAwaitingAck}</strong>{analytics.oldestAwaitingAckDays > 0 && <span className="bc-muted" style={{ fontSize: 13 }}> · oldest {analytics.oldestAwaitingAckDays}d</span>}</div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Acknowledged</div><strong style={{ fontSize: 18, color: '#1f7a4d' }}>{analytics.acknowledged}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Ack rate</div><strong style={{ fontSize: 18 }}>{analytics.ackRate === null ? '—' : `${analytics.ackRate}%`}</strong></div>
            <div><div className="bc-muted" style={{ fontSize: 13 }}>Status mix</div><div style={{ fontSize: 13 }}>{analytics.byStatus.acknowledged} ack · {analytics.byStatus.issued} issued · {analytics.byStatus.draft} draft</div></div>
          </div>
          {analytics.byPurpose.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {analytics.byPurpose.map((p) => <span key={p.purpose} className="bc-chip">{purposeLabel(p.purpose)}: {p.count}</span>)}
            </div>
          )}
        </div>
      )}

      <form onSubmit={addTransmittal} className="bc-card" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 160 }}><label className="bc-label" htmlFor="ts">Subject</label><input id="ts" className="bc-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="IFC drawings — Block A" /></div>
        <div style={{ minWidth: 140 }}><label className="bc-label" htmlFor="tt">To party</label><input id="tt" className="bc-input" value={toParty} onChange={(e) => setToParty(e.target.value)} placeholder="Main contractor" /></div>
        <div><label className="bc-label" htmlFor="tpu">Purpose</label>
          <select id="tpu" className="bc-input" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            {PURPOSES.map((p) => <option key={p} value={p}>{purposeLabel(p)}</option>)}
          </select>
        </div>
        <div><label className="bc-label" htmlFor="tm">Method</label>
          <select id="tm" className="bc-input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <button className="bc-btn" disabled={!subject.trim() || !toParty.trim()}>Draft transmittal</button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <div>
          <h2 style={{ fontSize: 16 }}>Transmittals</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {transmittals.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No transmittals.</p></div> : transmittals.map((t) => (
              <div key={t.id} className="bc-card" style={{ cursor: 'pointer', outline: selected?.transmittal.id === t.id ? '2px solid var(--bc-accent)' : 'none' }} onClick={() => open(t.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}><strong>{t.number}</strong> · {t.subject}<div className="bc-muted" style={{ fontSize: 13 }}>{t.to_party} · {purposeLabel(t.purpose)}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                    <span className="bc-chip">{t.status}</span>
                    {t.status === 'draft' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); act(t, 'issue'); }}>Issue</button>}
                    {t.status === 'issued' && <button className="bc-btn" onClick={(e) => { e.stopPropagation(); act(t, 'acknowledge'); }}>Acknowledge</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 style={{ fontSize: 16 }}>{selected ? `${selected.transmittal.number} — items` : 'Select a transmittal'}</h2>
          {!selected ? (
            <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Pick a transmittal to see its document list. A transmittal needs at least one item before it can be issued.</p></div>
          ) : (
            <>
              {isDraft && (
                <form onSubmit={addItem} className="bc-card" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
                  <div><label className="bc-label" htmlFor="it">Type</label>
                    <select id="it" className="bc-input" value={itemType} onChange={(e) => setItemType(e.target.value)}>
                      {ITEM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div style={{ flex: 1, minWidth: 140 }}><label className="bc-label" htmlFor="idd">Description</label><input id="idd" className="bc-input" value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} placeholder="Drawing / document title" /></div>
                  <button className="bc-btn" disabled={!itemDesc.trim()}>Add item</button>
                </form>
              )}
              <div style={{ display: 'grid', gap: 10 }}>
                {selected.items.length === 0 ? <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No items yet.</p></div> : selected.items.map((it) => (
                  <div key={it.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ minWidth: 0 }}><strong>{it.description ?? '(untitled)'}</strong><div className="bc-muted" style={{ fontSize: 13 }}>{it.item_type}{it.copies > 1 ? ` · ${it.copies} copies` : ''}</div></div>
                  </div>
                ))}
              </div>
              {!isDraft && (
                <p className="bc-muted" style={{ fontSize: 13, marginTop: 10 }}>
                  Issued {selected.transmittal.issued_at ? `on ${new Date(selected.transmittal.issued_at).toLocaleDateString()}` : ''} — items are frozen.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
