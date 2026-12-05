'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  archiveFormTemplate,
  createFormTemplate,
  exportFormSubmissions,
  listFormSubmissions,
  listFormTemplates,
  publishFormTemplate,
  submitForm,
  updateFormTemplate,
  type FormFieldDef,
  type FormFieldType,
  type FormSubmission,
  type FormTemplate,
} from '@/lib/api';

const FIELD_TYPES: FormFieldType[] = ['text', 'textarea', 'number', 'boolean', 'date', 'select', 'multiselect'];
const STATUS_COLOR: Record<string, string> = { draft: '#8a6d1f', published: '#1f7a4d', archived: 'rgba(0,0,0,0.25)' };

function emptyField(): FormFieldDef {
  return { key: '', label: '', type: 'text', required: false };
}

export default function FormsPage() {
  const { activeOrg } = useOrg();
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // builder (create a new draft, or edit an existing one)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<FormFieldDef[]>([emptyField()]);

  // detail panel (fill in + submissions) for a selected published template
  const [openId, setOpenId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try { setTemplates(await listFormTemplates(activeOrg.id)); setError(null); }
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

  function resetBuilder() {
    setEditingId(null); setEditingVersion(0); setTitle(''); setDescription(''); setFields([emptyField()]);
  }

  function startEdit(t: FormTemplate) {
    setEditingId(t.id); setEditingVersion(t.version); setTitle(t.title); setDescription(t.description ?? '');
    setFields(t.fields.length ? t.fields : [emptyField()]);
  }

  function setField(i: number, patch: Partial<FormFieldDef>) {
    setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  }

  async function openDetail(t: FormTemplate) {
    if (!activeOrg) return;
    if (openId === t.id) { setOpenId(null); return; }
    setAnswers({});
    try { setSubmissions(await listFormSubmissions(activeOrg.id, t.id)); setOpenId(t.id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load submissions'); }
  }

  async function exportCsv(t: FormTemplate) {
    if (!activeOrg) return;
    setBusy(true);
    try {
      const { filename, csv } = await exportFormSubmissions(activeOrg.id, t.id);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Export failed'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Custom forms</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Define your own typed forms (checklists, inspections, surveys). Author the field schema in <b>draft</b>, then{' '}
        <b>publish</b> to freeze it and collect validated submissions. Archive to stop new submissions.
      </p>

      {error && <p className="bc-error">{error}</p>}

      {/* Builder */}
      <div className="bc-card" style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>{editingId ? 'Edit draft' : 'New form template'}</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <input className="bc-input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          <input className="bc-input" placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} disabled={busy} />

          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>Fields</div>
          {fields.map((f, i) => (
            <div key={i} className="bc-card" style={{ padding: 8, display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input className="bc-input" placeholder="key (a-z_)" style={{ width: 140 }} value={f.key} onChange={(e) => setField(i, { key: e.target.value })} disabled={busy} />
                <input className="bc-input" placeholder="Label" style={{ flex: 1, minWidth: 120 }} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} disabled={busy} />
                <select className="bc-input" value={f.type} onChange={(e) => setField(i, { type: e.target.value as FormFieldType })} disabled={busy}>
                  {FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <label className="bc-muted" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={!!f.required} onChange={(e) => setField(i, { required: e.target.checked })} disabled={busy} /> required
                </label>
                <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy || fields.length === 1} onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}>✕</button>
              </div>
              {(f.type === 'select' || f.type === 'multiselect') && (
                <input className="bc-input" placeholder="options, comma-separated" value={(f.options ?? []).join(', ')} onChange={(e) => setField(i, { options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} disabled={busy} />
              )}
              {(f.type === 'number' || f.type === 'text' || f.type === 'textarea') && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="bc-input" type="number" placeholder={f.type === 'number' ? 'min value' : 'min length'} style={{ width: 130 }} value={f.min ?? ''} onChange={(e) => setField(i, { min: e.target.value === '' ? undefined : Number(e.target.value) })} disabled={busy} />
                  <input className="bc-input" type="number" placeholder={f.type === 'number' ? 'max value' : 'max length'} style={{ width: 130 }} value={f.max ?? ''} onChange={(e) => setField(i, { max: e.target.value === '' ? undefined : Number(e.target.value) })} disabled={busy} />
                </div>
              )}
            </div>
          ))}
          <div>
            <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => setFields((fs) => [...fs, emptyField()])}>+ Add field</button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button className="bc-btn" disabled={busy || !title.trim()} onClick={() => run(async () => {
              const payload = { title: title.trim(), description: description.trim() || undefined, fields };
              if (editingId) await updateFormTemplate(activeOrg.id, editingId, editingVersion, payload);
              else await createFormTemplate(activeOrg.id, payload);
              resetBuilder();
            })}>{editingId ? 'Save draft' : 'Create draft'}</button>
            {editingId && <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={resetBuilder}>Cancel</button>}
          </div>
        </div>
      </div>

      {/* Template list */}
      <div style={{ display: 'grid', gap: 12 }}>
        {templates.length === 0 && <p className="bc-muted">No form templates yet.</p>}
        {templates.map((t) => (
          <div key={t.id} className="bc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  {t.code} — {t.title}{' '}
                  <span className="bc-chip" style={{ background: STATUS_COLOR[t.status], color: '#fff' }}>{t.status}</span>
                </div>
                {t.description && <div className="bc-muted" style={{ fontSize: 13 }}>{t.description}</div>}
                <div className="bc-muted" style={{ fontSize: 12, marginTop: 4 }}>{t.fields.length} field(s): {t.fields.map((f) => f.label).join(', ')}</div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'end' }}>
                {t.status === 'draft' && <>
                  <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => startEdit(t)}>Edit</button>
                  <button className="bc-btn" disabled={busy} onClick={() => run(() => publishFormTemplate(activeOrg.id, t.id, t.version))}>Publish</button>
                </>}
                {t.status === 'published' && <button className="bc-btn" style={{ background: 'var(--bc-secondary)' }} disabled={busy} onClick={() => void openDetail(t)}>{openId === t.id ? 'Hide' : 'Fill / submissions'}</button>}
                {t.status !== 'archived' && <button className="bc-btn" style={{ background: '#b23b3b' }} disabled={busy} onClick={() => { if (confirm('Archive this template? No new submissions will be accepted.')) void run(() => archiveFormTemplate(activeOrg.id, t.id, t.version)); }}>Archive</button>}
              </div>
            </div>

            {openId === t.id && t.status === 'published' && (
              <div style={{ marginTop: 12, borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Fill in</div>
                <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
                  {t.fields.map((f) => (
                    <label key={f.key} style={{ fontSize: 13, display: 'grid', gap: 2 }}>
                      <span>{f.label}{f.required ? ' *' : ''}</span>
                      {f.type === 'textarea' ? (
                        <textarea className="bc-input" value={String(answers[f.key] ?? '')} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.value }))} disabled={busy} />
                      ) : f.type === 'boolean' ? (
                        <input type="checkbox" checked={!!answers[f.key]} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.checked }))} disabled={busy} />
                      ) : f.type === 'select' ? (
                        <select className="bc-input" value={String(answers[f.key] ?? '')} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.value || undefined }))} disabled={busy}>
                          <option value="">—</option>
                          {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : f.type === 'multiselect' ? (
                        <select className="bc-input" multiple value={(answers[f.key] as string[]) ?? []} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: Array.from(e.target.selectedOptions).map((o) => o.value) }))} disabled={busy}>
                          {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input className="bc-input" type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={String(answers[f.key] ?? '')} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: f.type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value || undefined }))} disabled={busy} />
                      )}
                    </label>
                  ))}
                  <div>
                    <button className="bc-btn" disabled={busy} onClick={() => run(async () => {
                      await submitForm(activeOrg.id, t.id, { data: answers });
                      setSubmissions(await listFormSubmissions(activeOrg.id, t.id));
                      setAnswers({});
                    })}>Submit</button>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '16px 0 8px' }}>
                  <span style={{ fontWeight: 600 }}>Submissions ({submissions.length})</span>
                  {submissions.length > 0 && (
                    <button className="bc-btn" style={{ background: 'var(--bc-secondary)', padding: '2px 10px' }} disabled={busy} onClick={() => void exportCsv(t)}>Export CSV</button>
                  )}
                </div>
                {submissions.length === 0 ? <p className="bc-muted">None yet.</p> : (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {submissions.map((s) => (
                      <div key={s.id} className="bc-card" style={{ padding: 8, fontSize: 13 }}>
                        <div className="bc-muted" style={{ fontSize: 11 }}>{new Date(s.created_at).toLocaleString()} · v{s.template_version}</div>
                        <code style={{ wordBreak: 'break-all' }}>{JSON.stringify(s.data)}</code>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
