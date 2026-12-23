'use client';

import { useState } from 'react';
import { deletePlot, getFeasibility, verifyPlot, type Feasibility, type Plot } from '@/lib/api';
import { areaLong, day, LAND_USES, OWNER_TYPES, rupees, sqm, STATUS, surveyNo, UNIT_LABEL } from './format';
import { Field } from './PlotForm';

export const PORTALS = {
  patta: 'https://eservices.tn.gov.in/',
  map: 'https://www.tngis.tn.gov.in/apps/gi_viewer/',
  value: 'https://tnreginet.gov.in/',
};
const MATCH = { survey: 'this survey number', street: 'this street', village: 'the whole village' };
export function Portal({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

export function PlotDetails({ orgId, plot, canManage, canCost, onChanged, onEdit, onDeleted, onAddRate }: {
  orgId: string; plot: Plot; canManage: boolean; canCost: boolean; onChanged: (p: Plot) => void; onEdit: () => void; onDeleted: () => void; onAddRate: () => void;
}) {
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : 'That did not work'); } finally { setBusy(false); }
  }
  const mark = (status: string) => run(async () => { onChanged(await verifyPlot(orgId, plot.id, status, reference.trim())); setReference(''); });
  const drawn = plot.drawn_area_sqm;
  const differs = drawn != null && Math.abs(drawn - plot.extent_sqm) / plot.extent_sqm > 0.05;

  return (
    <div>
      <h2>{plot.label ?? `Survey ${surveyNo(plot)}`}</h2>
      <p className="bc-muted">{[plot.street, plot.village, plot.taluk !== plot.village && plot.taluk, plot.district].filter(Boolean).join(', ')}</p>

      <div className="land-value">
        {plot.guideline_value ? <>
          <span>Guideline value</span>
          <strong>{rupees(plot.guideline_value)}</strong>
          <span>₹{Number(plot.guideline_rate).toLocaleString('en-IN')} per {UNIT_LABEL[plot.guideline_unit!]}, set for {MATCH[plot.guideline_match!]} from {day(plot.guideline_from!)}. Source: {plot.guideline_source}</span>
        </> : <>
          <span>No guideline value recorded for this place.</span>
          <span><Portal href={PORTALS.value}>Look it up on TNREGINET</Portal>{canManage && <>, then <button className="land-link" onClick={onAddRate}>add it here</button></>}</span>
        </>}
      </div>

      <dl className="land-facts">
        <dt>Owner</dt><dd>{plot.owner_hidden ? 'Hidden. You need permission to see owner names.' : plot.owner_name ?? 'Not recorded'}</dd>
        <dt>Owner type</dt><dd>{OWNER_TYPES[plot.owner_type]}</dd>
        <dt>Patta number</dt><dd>{plot.patta_no ?? 'Not recorded'}</dd>
        <dt>Survey number</dt><dd>{surveyNo(plot)}</dd>
        <dt>Extent</dt><dd>{areaLong(plot.extent_sqm)}{differs && <span className="land-warn">The drawing measures {areaLong(drawn)}. Check which is right.</span>}</dd>
        <dt>Land use</dt><dd>{LAND_USES[plot.land_use]}</dd>
        {plot.project_name && <><dt>Project</dt><dd>{plot.project_name}</dd></>}
        {plot.notes && <><dt>Notes</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{plot.notes}</dd></>}
        <dt>Record</dt>
        <dd><span className={`land-status ${plot.record_status}`}>{STATUS[plot.record_status]}</span>
          {plot.verified_at && <> by {plot.verified_by_name ?? 'someone'} on {day(plot.verified_at)}{plot.verification_ref && `: ${plot.verification_ref}`}</>}
        </dd>
      </dl>

      <div className="land-box">
        <strong>Check with the government record</strong>
        <p>Your team entered this plot. It is not proof of ownership. Compare it with the <Portal href={PORTALS.patta}>official patta</Portal> and the <Portal href={PORTALS.map}>government land map</Portal>.</p>
        {canManage && (plot.record_status === 'unverified' ? <>
          <Field label="What did you check?">
            <input className="bc-input" value={reference} maxLength={300} placeholder="Patta copy dated 22 Dec" onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div className="land-row">
            <button className="bc-btn" disabled={busy || !reference.trim()} onClick={() => void mark('verified')}>Mark verified</button>
            <button className="bc-btn land-plain" disabled={busy} onClick={() => void mark('disputed')}>Mark disputed</button>
          </div>
        </> : <button className="bc-btn land-plain" disabled={busy} onClick={() => void mark('unverified')}>Reset to not verified</button>)}
      </div>

      <BuildCheck orgId={orgId} plot={plot} />
      {canCost && <p><a href={`/dashboard/building?plot=${plot.id}`}>Plan a building on this plot: cost and full rules check</a></p>}
      {error && <p className="bc-error" role="alert">{error}</p>}
      {canManage && (
        <div className="land-row">
          <button className="bc-btn land-plain" onClick={onEdit}>Edit plot</button>
          <button className="bc-btn land-plain land-danger" disabled={busy}
            onClick={() => { if (window.confirm(`Delete survey ${surveyNo(plot)}, ${plot.village}? This cannot be undone.`)) void run(async () => { await deletePlot(orgId, plot.id); onDeleted(); }); }}>
            Delete plot
          </button>
        </div>
      )}
    </div>
  );
}

function BuildCheck({ orgId, plot }: { orgId: string; plot: Plot }) {
  const [f, setF] = useState<Record<string, string>>({ roadWidthM: '9', buildingHeightM: '9', dwellings: '2', commercialSqm: '0', area: 'other', plotWidthM: '', plotDepthM: '' });
  const [result, setResult] = useState<Feasibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const field = (k: string, label: string, required = true) => (
    <Field label={label}>
      <input className="bc-input" type="number" min="0" step="any" required={required} value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setResult(null); }} />
    </Field>
  );
  async function check(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try { setResult(await getFeasibility(orgId, plot.id, Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')))); }
    catch (err) { setError(err instanceof Error ? err.message : 'The check failed'); }
  }
  const s = result?.setbacks;
  return (
    <details className="land-box">
      <summary>What can be built here?</summary>
      <form onSubmit={check} className="land-form">
        <div className="land-two">
          {field('roadWidthM', 'Road width (m)')}
          {field('buildingHeightM', 'Building height (m)')}
          {field('dwellings', 'Number of homes')}
          {field('commercialSqm', 'Shops or offices (sq m)')}
          {field('plotWidthM', 'Plot width (m), optional', false)}
          {field('plotDepthM', 'Plot depth (m), optional', false)}
        </div>
        <Field label="Area type">
          <select className="bc-input" value={f.area} onChange={(e) => { setF({ ...f, area: e.target.value }); setResult(null); }}>
            <option value="other">Normal area</option>
            <option value="continuous">Continuous building area</option>
            <option value="ews">Economically weaker section area</option>
          </select>
        </Field>
        <button className="bc-btn">Check the rules</button>
      </form>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {result && s && (
        <div aria-live="polite">
          <p><span className={`land-status ${result.allowed ? 'verified' : 'disputed'}`}>{result.allowed ? 'Fits these rules' : 'Does not fit'}</span></p>
          {result.issues.length > 0 && <ul>{result.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
          <dl className="land-facts">
            <dt>Most floor area</dt><dd>{sqm(result.maxFloorAreaSqm)} at FSI {result.fsi}</dd>
            <dt>Height limit</dt><dd>{result.maxHeightM} m{result.maxFloors && ` (${result.maxFloors})`}</dd>
            {result.maxDwellings != null && <><dt>Most homes</dt><dd>{result.maxDwellings}</dd></>}
            <dt>Open space</dt>
            <dd>Front {s.frontM} m, rear {s.rearM} m, {s.sides === 0 ? 'none at the sides' : `${s.sideM} m on ${s.sides === 2 ? 'both sides' : 'one side'}`}
              {s.note && <span className="land-warn">{s.note}</span>}</dd>
            {result.footprintSqm != null && result.footprintSqm > 0 && <><dt>Ground floor</dt><dd>Up to {sqm(result.footprintSqm)}. Using the full floor area takes {result.floorsToUseFsi} floors.</dd></>}
            {result.premium && <><dt>Extra floor area</dt><dd>{sqm(result.premium.extraFloorAreaSqm)} more ({result.premium.percent}%) against payment{result.premium.charge != null && ` of about ${rupees(result.premium.charge)}`}</dd></>}
          </dl>
          <p className="bc-muted" style={{ fontSize: 13 }}>{result.rule}. Uses a plot area of {sqm(result.plotAreaSqm)}. {result.notice}</p>
        </div>
      )}
    </details>
  );
}
