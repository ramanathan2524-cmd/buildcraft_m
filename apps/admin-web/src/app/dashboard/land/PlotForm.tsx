'use client';

import { useState } from 'react';
import type { AreaUnit, Plot, PlotInput, Project } from '@/lib/api';
import { savePlot } from '@/lib/api';
import type { Point } from './LandMap';
import { LAND_USES, OWNER_TYPES, SQM, UNIT_LABEL } from './format';

const DISTRICTS = ['Chennai', 'Chengalpattu', 'Kancheepuram', 'Tiruvallur', 'Ranipet', 'Vellore', 'Tiruvannamalai', 'Villupuram',
  'Cuddalore', 'Kallakurichi', 'Salem', 'Namakkal', 'Dharmapuri', 'Krishnagiri', 'Tirupathur', 'Erode', 'Coimbatore', 'Tiruppur',
  'Nilgiris', 'Karur', 'Tiruchirappalli', 'Perambalur', 'Ariyalur', 'Thanjavur', 'Tiruvarur', 'Nagapattinam', 'Mayiladuthurai',
  'Pudukkottai', 'Dindigul', 'Madurai', 'Theni', 'Sivaganga', 'Ramanathapuram', 'Virudhunagar', 'Thoothukudi', 'Tirunelveli',
  'Tenkasi', 'Kanniyakumari'];

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className="bc-label">{label}</span>{children}</label>;
}
export function Options({ of }: { of: Record<string, string> }) {
  return <>{Object.entries(of).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</>;
}

/** Add or edit a plot. The outline comes from points clicked on the map. */
export function PlotForm({ orgId, plot, projects, points, drawing, setDrawing, setPoints, onSaved, onCancel }: {
  orgId: string; plot: Plot | null; projects: Project[]; points: Point[]; drawing: boolean;
  setDrawing: (on: boolean) => void; setPoints: (p: Point[]) => void; onSaved: (p: Plot) => void; onCancel: () => void;
}) {
  const [f, setF] = useState<Record<string, string>>(() => ({
    label: plot?.label ?? '', district: plot?.district ?? 'Chennai', taluk: plot?.taluk ?? '', village: plot?.village ?? '',
    street: plot?.street ?? '', surveyNo: plot?.survey_no ?? '', subdivisionNo: plot?.subdivision_no ?? '',
    pattaNo: plot?.patta_no ?? '', ownerName: plot?.owner_name ?? '', ownerType: plot?.owner_type ?? 'unknown',
    landUse: plot?.land_use ?? 'residential', notes: plot?.notes ?? '', projectId: plot?.project_id ?? '',
  }));
  const [extent, setExtent] = useState(plot ? String(+(plot.extent_sqm / SQM.sqft).toFixed(2)) : '');
  const [unit, setUnit] = useState<AreaUnit>('sqft');
  const [extentTouched, setExtentTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initial] = useState(f);
  const bind = (k: string) => ({
    className: 'bc-input', value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }),
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (points.length > 0 && points.length < 3) { setError('Mark at least 3 corners, or clear the drawing.'); return; }
    setSaving(true);
    setError(null);
    // When editing, send only what changed: other edits must not reset a verification.
    const input: Record<string, unknown> = Object.fromEntries(
      Object.entries(f).filter(([k, v]) => (plot ? v !== initial[k] : v !== '')),
    );
    if ('projectId' in input) input.projectId = f.projectId || null;
    if (extent && (!plot || extentTouched)) { input.extent = Number(extent); input.extentUnit = unit; }
    if (points.length >= 3) input.geometry = { type: 'Polygon', coordinates: [[...points, points[0]]] };
    if (plot) input.version = plot.version;
    try { onSaved(await savePlot(orgId, input as PlotInput, plot?.id)); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save the plot'); setSaving(false); }
  }

  return (
    <form onSubmit={save} className="land-form">
      <h2>{plot ? 'Edit plot' : 'Add a plot'}</h2>
      <div className="land-draw">
        <p>{drawing ? `Click each corner of the plot on the map. ${points.length} marked.`
          : points.length ? `Outline drawn with ${points.length} corners.`
          : plot?.geometry ? 'This plot has an outline. Draw again to replace it.' : 'Draw the outline from the FMB sketch, if you have it.'}</p>
        <div className="land-row">
          <button type="button" className="bc-btn land-plain" onClick={() => setDrawing(!drawing)}>
            {drawing ? 'Finish drawing' : points.length ? 'Add corners' : 'Draw on map'}
          </button>
          {points.length > 0 && <>
            <button type="button" className="bc-btn land-plain" onClick={() => setPoints(points.slice(0, -1))}>Undo corner</button>
            <button type="button" className="bc-btn land-plain" onClick={() => setPoints([])}>Clear</button>
          </>}
        </div>
      </div>
      <div className="land-two">
        <Field label="District"><input {...bind('district')} list="tn-districts" required maxLength={80} /></Field>
        <Field label="Taluk"><input {...bind('taluk')} maxLength={80} /></Field>
        <Field label="Village"><input {...bind('village')} required maxLength={120} /></Field>
        <Field label="Street"><input {...bind('street')} maxLength={160} /></Field>
        <Field label="Survey number"><input {...bind('surveyNo')} required maxLength={40} /></Field>
        <Field label="Sub-division"><input {...bind('subdivisionNo')} maxLength={40} /></Field>
        <Field label="Patta number"><input {...bind('pattaNo')} maxLength={40} /></Field>
        <Field label="Owner type"><select {...bind('ownerType')}><Options of={OWNER_TYPES} /></select></Field>
      </div>
      {!plot?.owner_hidden && <Field label="Owner name, as on the patta"><input {...bind('ownerName')} maxLength={200} /></Field>}
      <div className="land-two">
        <Field label="Extent on the patta">
          <input className="bc-input" type="number" min="0" step="any" value={extent} required={!plot && points.length < 3}
            onChange={(e) => { setExtent(e.target.value); setExtentTouched(true); }} />
        </Field>
        <Field label="Unit">
          <select className="bc-input" value={unit} onChange={(e) => { setUnit(e.target.value as AreaUnit); setExtentTouched(true); }}><Options of={UNIT_LABEL} /></select>
        </Field>
        <Field label="Land use"><select {...bind('landUse')}><Options of={LAND_USES} /></select></Field>
        <Field label="Project">
          <select {...bind('projectId')}><option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </Field>
      </div>
      <Field label="Name for this plot"><input {...bind('label')} maxLength={120} /></Field>
      <Field label="Notes"><textarea {...bind('notes')} rows={2} maxLength={2000} /></Field>
      <datalist id="tn-districts">{DISTRICTS.map((d) => <option key={d} value={d} />)}</datalist>
      {error && <p className="bc-error" role="alert">{error}</p>}
      <div className="land-row">
        <button className="bc-btn" disabled={saving}>{saving ? 'Saving…' : 'Save plot'}</button>
        <button type="button" className="bc-btn land-plain" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
