'use client';

import { useId, useState } from 'react';
import type { Permit, PermitChange, PermitStatus } from '@/lib/api';
import { STATUS, alertText, shortDate } from './text';

/** Remounted by its key after each save, so the form always starts from the stored values. */
export function PermitCard({ permit: p, open, busy, canEdit, onToggle, onSave, onDelete }: {
  permit: Permit; open: boolean; busy: boolean; canEdit: boolean; onToggle: () => void; onSave: (c: PermitChange) => void; onDelete: () => void;
}) {
  const id = useId();
  const stored = {
    status: p.status, documents: p.documents, referenceNo: p.reference_no ?? '', dueOn: p.due_on ?? '', appliedOn: p.applied_on ?? '',
    grantedOn: p.granted_on ?? '', expiresOn: p.expires_on ?? '', fee: p.fee == null ? '' : String(p.fee), note: p.note ?? '',
  };
  const [f, setF] = useState(stored);
  const [paper, setPaper] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const changed = JSON.stringify(f) !== JSON.stringify(stored) || paper.trim() !== '';
  const ready = p.documents.filter((d) => d.done).length;
  const alert = alertText(p);
  const facts = [
    p.authority,
    p.documents.length > 0 && ['todo', 'rejected'].includes(p.status) && `${ready} of ${p.documents.length} papers ready`,
    p.status === 'applied' && p.applied_on && `applied ${shortDate(p.applied_on)}`,
    p.status === 'granted' && p.granted_on && `granted ${shortDate(p.granted_on)}`,
    p.status === 'granted' && p.expires_on && `valid to ${shortDate(p.expires_on)}`,
  ].filter(Boolean).join(' · ');

  const addPaper = () => (paper.trim() ? [...f.documents, { name: paper.trim(), done: false }] : f.documents);
  const save = () => onSave({
    status: f.status, documents: addPaper(), referenceNo: f.referenceNo.trim() || null, dueOn: f.dueOn || null, appliedOn: f.appliedOn || null,
    grantedOn: f.grantedOn || null, expiresOn: f.expiresOn || null, fee: f.fee === '' ? null : Number(f.fee), note: f.note.trim() || null,
  });
  const date = (k: 'dueOn' | 'appliedOn' | 'grantedOn' | 'expiresOn', label: string) => (
    <label><span className="bc-label">{label}</span><input className="bc-input" type="date" value={f[k]} onChange={(e) => set({ [k]: e.target.value })} /></label>
  );

  return (
    <article className={`bc-card permit ${p.status}`}>
      <h3>
        <button className="permit-top" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <i aria-hidden>{p.status === 'granted' ? '✓' : p.status === 'rejected' ? '!' : p.status === 'not_needed' ? '–' : ''}</i>
          <span><strong>{p.title}</strong><small>{facts}</small></span>
          <span className="permit-tags">
            {alert && <em className={p.alert === 'due_soon' || p.alert === 'expiring' ? 'soon' : 'late'}>{alert}</em>}
            {!p.certain && p.status === 'todo' && <em>Check if needed</em>}
            <b>{STATUS[p.status]}</b>
          </span>
        </button>
      </h3>
      {open && (
        <div className="permit-body" id={id}>
          {p.why && <p>{p.why}</p>}
          <fieldset disabled={!canEdit || busy}>
            <div className="permit-status" role="radiogroup" aria-label="Status">
              {(Object.keys(STATUS) as PermitStatus[]).map((s) => (
                <label key={s}><input type="radio" name={`${id}-status`} checked={f.status === s} onChange={() => set({ status: s })} />{STATUS[s]}</label>
              ))}
            </div>
            <div className="permit-cols">
              <div>
                <h4>Papers</h4>
                <ul>{f.documents.map((d, k) => (
                  <li key={k}>
                    <label><input type="checkbox" checked={d.done} onChange={(e) => set({ documents: f.documents.map((x, n) => (n === k ? { ...x, done: e.target.checked } : x)) })} /> {d.name}</label>
                    {canEdit && <button type="button" aria-label={`Remove ${d.name}`} onClick={() => set({ documents: f.documents.filter((_, n) => n !== k) })}>×</button>}
                  </li>
                ))}</ul>
                {canEdit && (
                  <div className="permits-row">
                    <input className="bc-input" aria-label="Another paper" placeholder="Another paper" maxLength={160} value={paper} onChange={(e) => setPaper(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); set({ documents: addPaper() }); setPaper(''); } }} />
                    <button type="button" className="bc-btn permits-plain" disabled={!paper.trim()} onClick={() => { set({ documents: addPaper() }); setPaper(''); }}>Add</button>
                  </div>
                )}
              </div>
              <div className="permit-fields">
                <label><span className="bc-label">Application number</span><input className="bc-input" maxLength={100} value={f.referenceNo} onChange={(e) => set({ referenceNo: e.target.value })} /></label>
                <label><span className="bc-label">Fee paid (₹)</span><input className="bc-input" type="number" min="0" step="0.01" value={f.fee} onChange={(e) => set({ fee: e.target.value })} /></label>
                {date('dueOn', 'Target date')}
                {date('appliedOn', 'Applied on')}
                {date('grantedOn', 'Granted on')}
                {date('expiresOn', 'Valid to')}
                {f.status === 'granted' && !f.expiresOn && (p.key === 'planning' || p.key === 'building') && p.status !== 'granted' && (
                  <p className="permit-wide bc-muted">Leave &quot;Valid to&quot; empty to fill in five years.</p>
                )}
                <label className="permit-wide"><span className="bc-label">Note</span><textarea className="bc-input" rows={2} maxLength={2000} value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
              </div>
            </div>
            {canEdit && (
              <div className="permits-row">
                <button type="button" className="bc-btn" disabled={!changed} onClick={save}>Save</button>
                <button type="button" className="bc-btn permits-plain permits-danger" onClick={onDelete}>Delete</button>
              </div>
            )}
          </fieldset>
        </div>
      )}
    </article>
  );
}
