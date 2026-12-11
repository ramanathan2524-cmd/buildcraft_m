'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  approveInspection,
  createInspection,
  createInspectionTemplate,
  getInspection,
  getInspectionAnalytics,
  listInspectionTemplates,
  listInspections,
  listProjects,
  respondInspectionItem,
  submitInspection,
  type Inspection,
  type InspectionAnalytics,
  type InspectionDetail,
  type InspectionTemplate,
  type Project,
} from '@/lib/api';

export default function InspectionsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [templates, setTemplates] = useState<InspectionTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [analytics, setAnalytics] = useState<InspectionAnalytics | null>(null);
  const [open, setOpen] = useState<InspectionDetail | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplItems, setTplItems] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => {
      setProjects(p);
      setProjectId((cur) => cur || p[0]?.id || '');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [activeOrg]);

  const loadTemplates = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const t = await listInspectionTemplates(activeOrg.id);
      setTemplates(t);
      setTemplateId((cur) => cur || t[0]?.id || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load templates');
    }
  }, [activeOrg]);

  const loadInspections = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      const [rows, stats] = await Promise.all([
        listInspections(activeOrg.id, projectId),
        getInspectionAnalytics(activeOrg.id, projectId).catch(() => null),
      ]);
      setInspections(rows);
      setAnalytics(stats);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load inspections');
    }
  }, [activeOrg, projectId]);

  useEffect(() => { void loadTemplates(); }, [loadTemplates]);
  useEffect(() => { void loadInspections(); }, [loadInspections]);

  async function makeTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !tplName.trim()) return;
    const items = tplItems.split('\n').map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) { setError('Add at least one checklist item'); return; }
    try {
      await createInspectionTemplate(activeOrg.id, { name: tplName.trim(), items });
      setTplName(''); setTplItems('');
      await loadTemplates();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs inspection:approve)'); }
  }

  async function startInspection() {
    if (!activeOrg || !projectId || !templateId) return;
    try {
      const d = await createInspection(activeOrg.id, { projectId, templateId });
      setOpen(d);
      await loadInspections();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create inspection'); }
  }

  async function openInspection(id: string) {
    if (!activeOrg) return;
    try { setOpen(await getInspection(activeOrg.id, id)); } catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }

  async function respond(itemId: string, response: string) {
    if (!activeOrg || !open) return;
    try {
      await respondInspectionItem(activeOrg.id, open.inspection.id, itemId, { response });
      setOpen(await getInspection(activeOrg.id, open.inspection.id));
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed'); }
  }

  async function submit() {
    if (!activeOrg || !open) return;
    try {
      await submitInspection(activeOrg.id, open.inspection.id, open.inspection.version);
      setOpen(await getInspection(activeOrg.id, open.inspection.id));
      await loadInspections();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to submit'); }
  }

  async function approve(result: 'passed' | 'failed') {
    if (!activeOrg || !open) return;
    const signature = window.prompt('Sign off — your printed name:');
    if (!signature) return;
    try {
      await approveInspection(activeOrg.id, open.inspection.id, { result, signature }, open.inspection.version);
      setOpen(await getInspection(activeOrg.id, open.inspection.id));
      await loadInspections();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed (needs inspection:approve)'); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Inspections</h1>
      {error && <p className="bc-error">{error}</p>}

      <form onSubmit={makeTemplate} className="bc-card" style={{ marginBottom: 16 }}>
        <div className="bc-label">New checklist template (needs inspection:approve)</div>
        <input className="bc-input" placeholder="Template name" value={tplName} onChange={(e) => setTplName(e.target.value)} />
        <textarea className="bc-input" style={{ marginTop: 8, minHeight: 72 }} placeholder="One checklist item per line" value={tplItems} onChange={(e) => setTplItems(e.target.value)} />
        <button className="bc-btn" style={{ marginTop: 8 }} disabled={!tplName.trim()}>Create template</button>
      </form>

      <div className="bc-card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <div>
          <label className="bc-label" htmlFor="ipx">Project</label>
          <select id="ipx" className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="bc-label" htmlFor="itx">Template</label>
          <select id="itx" className="bc-input" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.length === 0 && <option value="">No templates</option>}
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.item_count})</option>)}
          </select>
        </div>
        <button className="bc-btn" onClick={startInspection} disabled={!templateId}>Start inspection</button>
      </div>

      {analytics && analytics.overall.total > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Quality — this project</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            {([
              ['Pass rate', analytics.overall.passRate, 'of decided'],
              ['First-pass yield', analytics.overall.firstPassRate, 'originals passed first time'],
              ['Re-inspection rate', analytics.overall.reinspectionRate, 'per decided original'],
            ] as const).map(([label, val, hint]) => (
              <div key={label}>
                <div style={{ fontSize: 24, fontWeight: 800 }}>{val == null ? '—' : `${val}%`}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{label}</div>
                <div className="bc-muted" style={{ fontSize: 11 }}>{hint}</div>
              </div>
            ))}
            <div style={{ marginLeft: 'auto', alignSelf: 'center' }}>
              <div className="bc-muted" style={{ fontSize: 12 }}>
                {analytics.overall.total} total · {analytics.overall.open} open · {analytics.overall.byStatus.passed} passed · {analytics.overall.byStatus.failed} failed · {analytics.overall.byStatus.reinspect} re-inspect
              </div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {inspections.map((i) => (
          <div key={i.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 600 }}>{i.title}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="bc-chip">{i.status}</span>
              <button className="bc-btn" style={{ background: 'var(--bc-primary)' }} onClick={() => openInspection(i.id)}>Open</button>
            </div>
          </div>
        ))}
      </div>

      {open && (
        <div className="bc-card" style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>{open.inspection.title}</h2>
            <span className="bc-chip">{open.inspection.status}</span>
          </div>
          <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            {open.items.map((it) => (
              <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--bc-border)', paddingBottom: 6 }}>
                <span>{it.text}</span>
                {open.inspection.status === 'draft' ? (
                  <select className="bc-input" style={{ width: 'auto' }} value={it.response === 'pending' ? '' : it.response} onChange={(e) => e.target.value && respond(it.id, e.target.value)}>
                    <option value="">answer…</option>
                    {['pass', 'fail', 'na'].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                ) : (
                  <span className="bc-chip">{it.response}</span>
                )}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            {open.inspection.status === 'draft' && <button className="bc-btn" onClick={submit}>Submit</button>}
            {open.inspection.status === 'submitted' && (
              <>
                <button className="bc-btn" onClick={() => approve('passed')}>Approve: pass</button>
                <button className="bc-btn" style={{ background: 'var(--bc-danger)' }} onClick={() => approve('failed')}>Approve: fail</button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
