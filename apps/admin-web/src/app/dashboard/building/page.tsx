'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildingPlanToEstimate, calculateBuilding, deleteBuildingPlan, listBuildingCities, listBuildingPlans, listDrawings, listPlots, listProjects,
  saveBuildingPlan, type BuildingCity, type BuildingPlan, type BuildingResult, type Drawing, type Plot, type Project,
} from '@/lib/api';
import { rupees, surveyNo } from '../land/format';
import { useOrg } from '../OrgProvider';
import { EMPTY, LENGTHS, SQFT, USES, cityFor, convertLengths, fromPlan, toInput, type FloorRow, type Form, type LengthUnit } from './form';
import { Compare } from './Compare';
import { RatesPanel } from './RatesPanel';
import { Results, VERDICT } from './Results';
import './building.css';

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const DESIGN = {
  none: 'No drawing linked', waiting: 'Drawing not approved yet', current: 'Matches the approved drawing', changed: 'The drawing changed after this plan. Check the sizes and save again.',
};
const FLOOR_NAMES = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor'];

export default function BuildingPage() {
  const { activeOrg, permissions } = useOrg();
  const can = (key: string) => !permissions || permissions.includes(key);
  const orgId = activeOrg?.id;
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [plans, setPlans] = useState<BuildingPlan[]>([]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [cities, setCities] = useState<BuildingCity[]>([]);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [plan, setPlan] = useState<BuildingPlan | null>(null);
  const [name, setName] = useState('');
  const [drawingId, setDrawingId] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [unit, setUnit] = useState<LengthUnit>('ft');
  const [result, setResult] = useState<BuildingResult | null>(null);
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [showRates, setShowRates] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [ratesVersion, setRatesVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const link = useRef<{ drawing?: string | null; plot?: string | null }>({});

  useEffect(() => {
    if (!orgId) return;
    const q = new URLSearchParams(window.location.search);
    link.current = { drawing: q.get('drawing'), plot: q.get('plot') };
    Promise.all([listProjects(orgId), listBuildingCities(orgId)]).then(([p, c]) => {
      setProjects(p);
      setCities(c);
      setProjectId(p.find((x) => x.id === q.get('project'))?.id ?? p[0]?.id ?? '');
    }).catch((e) => setError(message(e, 'Could not load this page')));
  }, [orgId]);

  const fillFromPlot = useCallback((p: Plot) => {
    const rate = p.guideline_value ? Number(p.guideline_value) / (p.extent_sqm / SQFT) : null;
    setForm((f) => ({
      ...f, plotSqft: String(Math.round(p.extent_sqm / SQFT)), width: '', depth: '', guideline: rate ? String(Number(rate.toFixed(2))) : '',
      city: cityFor(`${p.village} ${p.taluk}`, p.district, cities.map((c) => c.key)),
    }));
    setNotice(`Filled from survey ${surveyNo(p)}, ${p.village}. Check the place, plot width and road width.`);
  }, [cities]);

  useEffect(() => {
    if (!orgId || !cities.length || !(permissions ?? ['land:read']).includes('land:read')) return;
    listPlots(orgId).then(({ parcels }) => {
      setPlots(parcels);
      const wanted = parcels.find((p) => p.id === link.current.plot);
      if (wanted) { fillFromPlot(wanted); link.current.plot = null; }
    }).catch(() => undefined);
  }, [orgId, cities, permissions, fillFromPlot]);

  const loadPlans = useCallback(async () => {
    if (!orgId || !projectId) return;
    try { setPlans(await listBuildingPlans(orgId, projectId)); } catch (e) { setError(message(e, 'Could not load saved plans')); }
  }, [orgId, projectId]);
  useEffect(() => {
    setPlan(null);
    setDrawingId('');
    setDrawings([]);
    void loadPlans();
    if (!orgId || !projectId) return;
    let live = true;
    listDrawings(orgId, projectId).then((d) => {
      if (!live) return;
      setDrawings(d);
      const wanted = d.find((x) => x.id === link.current.drawing);
      if (wanted) { setDrawingId(wanted.id); setName(wanted.title); link.current.drawing = null; }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [orgId, projectId, loadPlans]);

  // Recalculate shortly after the last change. Only the newest answer is shown.
  useEffect(() => {
    if (!orgId || !cities.length) return;
    const made = toInput(form, unit);
    setStale(true);
    if ('missing' in made) { setError(made.missing); return; }
    let live = true;
    const timer = setTimeout(() => {
      calculateBuilding(orgId, made.input)
        .then((r) => { if (live) { setResult(r); setStale(false); setError(null); } })
        .catch((e) => live && setError(message(e, 'Could not work this out')));
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [orgId, cities, form, unit, ratesVersion]);

  if (!activeOrg || !orgId) return <p className="bc-muted">Select an organization first.</p>;

  const set = (patch: Partial<Form>) => { setForm((f) => ({ ...f, ...patch })); setSaved(null); };
  const field = (k: Exclude<keyof Form, 'floors' | 'hasSewer' | 'compoundWall'>, label: string, whole = false) => (
    <label>
      <span className="bc-label">{label}{(LENGTHS as readonly string[]).includes(k) && ` (${unit})`}</span>
      <input className="bc-input" type="number" min="0" step={whole ? 1 : 'any'} value={form[k]} onChange={(e) => set({ [k]: e.target.value })} />
    </label>
  );
  const setFloor = (at: number, patch: Partial<FloorRow>) => set({ floors: form.floors.map((f, k) => (k === at ? { ...f, ...patch } : f)) });
  const addFloor = () => {
    const last = form.floors.at(-1);
    const above = form.floors.filter((f) => f.use !== 'basement').length;
    set({ floors: [...form.floors, { name: FLOOR_NAMES[above] ?? `Floor ${above}`, use: last?.use === 'shops' ? 'shops' : 'homes', sqft: last?.sqft ?? '1000' }] });
  };
  const city = cities.find((c) => c.key === form.city);

  function open(p: BuildingPlan) {
    setPlan(p);
    setName(p.name);
    setDrawingId(p.drawing_id ?? '');
    setForm(fromPlan(p, unit));
    setSaved(null);
    setNotice(null);
  }
  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(message(e, fallback)); } finally { setBusy(false); }
  }
  const save = (asNew: boolean) => run(async () => {
    const made = toInput(form, unit);
    if ('missing' in made) throw new Error(made.missing);
    const p = await saveBuildingPlan(orgId, projectId, { name: name.trim(), drawingId: drawingId || null, input: made.input }, asNew || !plan ? undefined : plan);
    setPlan(p);
    setForm(fromPlan(p, unit));
    setSaved('Saved.');
    await loadPlans();
  }, 'Could not save');
  const estimate = () => run(async () => {
    if (!plan) return;
    const made = await buildingPlanToEstimate(orgId, plan.id);
    setPlan({ ...plan, estimate_id: made.estimate.id, estimate_number: made.estimate.number });
    setSaved(`Draft estimate ${made.estimate.number} is ready.`);
    await loadPlans();
  }, 'Could not make the estimate');
  const made = toInput(form, unit);
  const unsaved = !plan || 'missing' in made || JSON.stringify(fromPlan(plan, unit)) !== JSON.stringify(form) || name.trim() !== plan.name || drawingId !== (plan.drawing_id ?? '');

  return (
    <section className="plan">
      <div className="plan-head">
        <div><h1>Cost and rules</h1><p className="bc-muted">Enter the finished design to see what it costs to build and whether it meets the Tamil Nadu building rules.</p></div>
        <div className="plan-row">
          {plans.length > 1 && <button className="bc-btn plan-plain" onClick={() => setComparing(!comparing)}>Compare plans</button>}
          <button className="bc-btn plan-plain" onClick={() => setShowRates(!showRates)}>Our rates</button>
          <button className="bc-btn plan-plain" onClick={() => window.print()}>Print this view</button>
        </div>
      </div>
      {showRates && <RatesPanel orgId={orgId} city={form.city} cityName={city?.name ?? form.city} canEdit={can('estimate:approve')} onClose={() => setShowRates(false)}
        onSaved={() => { setRatesVersion((v) => v + 1); void loadPlans(); }} />}

      {comparing && plans.length > 1 && <Compare plans={plans} onOpen={(p) => { open(p); setComparing(false); }} onClose={() => setComparing(false)} />}

      <div className="plan-grid">
        <div className="plan-form">
          <fieldset className="bc-card">
            <legend>Project</legend>
            <div className="plan-fields">
              <label><span className="bc-label">Project</span>
                <select className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {!projects.length && <option value="">No projects yet</option>}
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
              <label><span className="bc-label">Design drawing</span>
                <select className="bc-input" value={drawingId} onChange={(e) => setDrawingId(e.target.value)}>
                  <option value="">None</option>
                  {drawings.map((d) => <option key={d.id} value={d.id}>{d.number} {d.title}{d.current_revision_id ? ' (approved)' : ''}</option>)}
                </select></label>
            </div>
            {plans.length > 0 && (
              <ul className="plan-saved" aria-label="Saved plans">
                {plans.map((p) => (
                  <li key={p.id}><button aria-pressed={plan?.id === p.id} onClick={() => open(p)}>
                    <strong>{p.name}</strong><span>{rupees(p.total ?? 0)}</span><small>{p.verdict && VERDICT[p.verdict].label}{p.design === 'changed' && '. Drawing changed'}</small>
                  </button></li>
                ))}
              </ul>
            )}
          </fieldset>

          <fieldset className="bc-card">
            <legend>Place and plot</legend>
            <div className="plan-fields">
              <label className="plan-wide"><span className="bc-label">City or local body</span>
                <select className="bc-input" value={form.city} onChange={(e) => set({ city: e.target.value })}>
                  {cities.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select></label>
              {plots.length > 0 && (
                <label className="plan-wide"><span className="bc-label">Fill from the land map</span>
                  <select className="bc-input" value="" onChange={(e) => { const p = plots.find((x) => x.id === e.target.value); if (p) fillFromPlot(p); }}>
                    <option value="">Choose a plot</option>
                    {plots.map((p) => <option key={p.id} value={p.id}>{p.label ?? `Survey ${surveyNo(p)}`}, {p.village}</option>)}
                  </select></label>
              )}
            </div>
            {notice && <p className="plan-note">{notice}</p>}
            <div className="plan-units" role="group" aria-label="Lengths in">
              {(['ft', 'm'] as const).map((u) => (
                <button key={u} type="button" aria-pressed={unit === u} onClick={() => { if (u !== unit) { setForm(convertLengths(form, u)); setUnit(u); } }}>{u === 'ft' ? 'Feet' : 'Metres'}</button>
              ))}
            </div>
            <div className="plan-fields">
              {field('plotSqft', 'Plot area (sq ft)')}
              {field('road', 'Road width')}
              {field('width', 'Plot width')}
              {field('depth', 'Plot depth')}
              {field('guideline', 'Guideline value (₹ per sq ft)')}
              <label><span className="bc-label">Area type</span>
                <select className="bc-input" value={form.areaType} onChange={(e) => set({ areaType: e.target.value as Form['areaType'] })}>
                  <option value="other">Normal area</option>
                  <option value="continuous">Continuous building area</option>
                  <option value="ews">Economically weaker section area</option>
                </select></label>
            </div>
          </fieldset>

          <fieldset className="bc-card">
            <legend>Building</legend>
            <div className="plan-floors">
              {form.floors.map((f, k) => (
                <div key={k} className="plan-floor">
                  <input className="bc-input" aria-label={`Floor ${k + 1} name`} value={f.name} maxLength={60} onChange={(e) => setFloor(k, { name: e.target.value })} />
                  <select className="bc-input" aria-label={`${f.name} use`} value={f.use} onChange={(e) => setFloor(k, { use: e.target.value as FloorRow['use'] })}>
                    {Object.entries(USES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <span className="plan-suffix"><input className="bc-input" type="number" min="0" step="any" aria-label={`${f.name} area in sq ft`} value={f.sqft} onChange={(e) => setFloor(k, { sqft: e.target.value })} />sq ft</span>
                  <button type="button" className="plan-x" aria-label={`Remove ${f.name}`} disabled={form.floors.length === 1} onClick={() => set({ floors: form.floors.filter((_, x) => x !== k) })}>×</button>
                </div>
              ))}
              <button type="button" className="bc-btn plan-plain" onClick={addFloor}>Add a floor</button>
            </div>
            <p className="plan-note">List floors from the lowest up. For parking under the building, make the ground floor Parking.</p>
            <div className="plan-fields">
              {field('homes', 'Number of homes', true)}
              {field('height', 'Building height')}
              {field('cars', 'Car spaces', true)}
              {field('twoWheelers', 'Two-wheeler spaces', true)}
            </div>
          </fieldset>

          <fieldset className="bc-card">
            <legend>Open space around the building</legend>
            <div className="plan-fields four">{field('front', 'Front')}{field('rear', 'Rear')}{field('left', 'Left')}{field('right', 'Right')}</div>
          </fieldset>

          <fieldset className="bc-card">
            <legend>Finish and extras</legend>
            <div className="plan-quality" role="radiogroup" aria-label="Finish">
              {([['basic', 'Basic', 'Simple tiles and fittings'], ['standard', 'Standard', 'Good vitrified tiles and branded fittings'], ['premium', 'Premium', 'Granite, teak and high-end fittings']] as const).map(([v, l, d]) => (
                <label key={v}><input type="radio" name="quality" checked={form.quality === v} onChange={() => set({ quality: v })} /><strong>{l}</strong>{result && <span>{rupees(result.finishes[v])}</span>}<small>{d}</small></label>
              ))}
            </div>
            <div className="plan-fields">
              {field('lifts', 'Lifts', true)}
              <div className="plan-ticks">
                <label><input type="checkbox" checked={form.compoundWall} onChange={(e) => set({ compoundWall: e.target.checked })} /> Compound wall</label>
                <label><input type="checkbox" checked={form.hasSewer} onChange={(e) => set({ hasSewer: e.target.checked })} /> Public sewer on the road</label>
              </div>
            </div>
          </fieldset>

          <fieldset className="bc-card">
            <legend>Time and money</legend>
            <div className="plan-fields">
              <label><span className="bc-label">Start month</span>
                <input className="bc-input" type="month" min="2000-01" max="2099-12" value={form.startMonth} onChange={(e) => set({ startMonth: e.target.value })} /></label>
              <label><span className="bc-label">Months to build</span>
                <input className="bc-input" type="number" min="1" max="120" step="1" value={form.months} placeholder={result ? `Usually about ${result.timeline.suggestedMonths}` : ''} onChange={(e) => set({ months: e.target.value })} /></label>
              {field('ownMoney', 'Own money (₹)')}
              {field('loanRate', 'Loan interest (% a year)')}
              {field('loanYears', 'Loan years', true)}
            </div>
            <p className="plan-note">Leave the loan boxes empty if there is no loan. The rest of the cost is taken as the loan.</p>
          </fieldset>
        </div>

        <aside className="bc-card plan-side" aria-live="polite">
          {error && <p className="bc-error" role="alert">{error}</p>}
          {result ? <Results result={result} stale={stale} startMonth={form.startMonth} /> : !error && <p className="bc-muted">Working it out…</p>}
          {can('estimate:create') && projectId && (
            <div className="plan-save">
              <label><span className="bc-label">Plan name</span>
                <input className="bc-input" value={name} maxLength={160} placeholder="Ground + 1 house, Velachery" onChange={(e) => { setName(e.target.value); setSaved(null); }} /></label>
              {plan && <p className="plan-note">{DESIGN[plan.design]}{plan.drawing_revision && plan.design !== 'none' ? ` (${plan.drawing_number}, revision ${plan.drawing_revision})` : ''}</p>}
              <div className="plan-row">
                <button className="bc-btn" disabled={busy || name.trim().length < 2} onClick={() => void save(false)}>{plan ? 'Save changes' : 'Save plan'}</button>
                {plan && <button className="bc-btn plan-plain" disabled={busy} onClick={() => void save(true)}>Save as new</button>}
                {plan && (plan.estimate_id
                  ? <Link className="bc-btn plan-plain" href="/dashboard/estimates">Open estimate {plan.estimate_number}</Link>
                  : <button className="bc-btn plan-plain" disabled={busy || unsaved} title={unsaved ? 'Save your changes first' : undefined} onClick={() => void estimate()}>Make an estimate</button>)}
                {plan && can('drawing:create') && <Link className="bc-btn plan-plain" href={`/dashboard/permits?project=${projectId}&plan=${plan.id}`}>List its permits</Link>}
                {plan && <button className="bc-btn plan-plain plan-danger" disabled={busy}
                  onClick={() => { if (window.confirm(`Delete the plan "${plan.name}"? This cannot be undone.`)) void run(async () => { await deleteBuildingPlan(orgId, plan.id); setPlan(null); await loadPlans(); }, 'Could not delete'); }}>Delete</button>}
              </div>
              {saved && <p className="plan-saved-note" role="status">{saved}</p>}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
