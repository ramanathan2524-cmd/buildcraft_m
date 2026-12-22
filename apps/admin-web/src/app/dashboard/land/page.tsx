'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getMyPermissions, listPlots, listProjects, listProjectSites, setProjectSite, type Plot, type Project, type ProjectSite } from '@/lib/api';
import { area, rupees, STATUS, surveyNo } from './format';
import { COLOURS, LandMap, type ColourBy, type MapTarget, type Point } from './LandMap';
import { PlotDetails } from './PlotDetails';
import { PlotForm } from './PlotForm';
import { ImportPanel, RatesPanel } from './RatesPanel';
import './land.css';

const PLACES: { name: string; center: Point; zoom: number }[] = [
  { name: 'Chennai city', center: [80.24, 13.06], zoom: 11.2 },
  { name: 'Ambattur', center: [80.155, 13.11], zoom: 13 },
  { name: 'Avadi', center: [80.1, 13.115], zoom: 13 },
  { name: 'Velachery', center: [80.22, 12.98], zoom: 13.5 },
  { name: 'Tambaram', center: [80.118, 12.925], zoom: 13 },
  { name: 'Sholinganallur (OMR)', center: [80.228, 12.9], zoom: 13 },
  { name: 'Kelambakkam', center: [80.22, 12.79], zoom: 13 },
  { name: 'Guduvanchery', center: [80.06, 12.845], zoom: 13 },
  { name: 'Chengalpattu', center: [79.985, 12.69], zoom: 13 },
  { name: 'Sriperumbudur', center: [79.95, 12.968], zoom: 13 },
  { name: 'Kancheepuram', center: [79.7, 12.835], zoom: 13 },
  { name: 'Tiruvallur', center: [79.91, 13.14], zoom: 13 },
  { name: 'All Tamil Nadu', center: [78.4, 10.9], zoom: 6.4 },
];
type Panel = 'list' | 'details' | 'form' | 'rates' | 'import' | 'site';

export default function LandPage() {
  const { activeOrg } = useOrg();
  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;
  return <Land key={activeOrg.id} orgId={activeOrg.id} />;
}

function Land({ orgId }: { orgId: string }) {
  const [plots, setPlots] = useState<Plot[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [sites, setSites] = useState<ProjectSite[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [perms, setPerms] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('list');
  const [editing, setEditing] = useState<Plot | null>(null);
  const [colourBy, setColourBy] = useState<ColourBy>('owner');
  const [target, setTarget] = useState<MapTarget | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState<Point[]>([]);
  const [tilted, setTilted] = useState(false);
  const [siteProject, setSiteProject] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (q: string, stale: () => boolean = () => false) => {
    try {
      const r = await listPlots(orgId, q);
      if (stale()) return;
      setPlots(r.parcels);
      setTruncated(r.truncated);
      setError(null);
    } catch (err) { if (!stale()) { setPlots((p) => p ?? []); setError(err instanceof Error ? err.message : 'Failed to load plots'); } }
  }, [orgId]);
  useEffect(() => {
    let old = false;
    const t = setTimeout(() => void load(query.trim(), () => old), query ? 300 : 0);
    return () => { old = true; clearTimeout(t); };
  }, [query, load]);
  const loadSites = useCallback(() => listProjectSites(orgId).then(setSites).catch(() => undefined), [orgId]);
  useEffect(() => {
    void loadSites();
    listProjects(orgId).then(setProjects).catch(() => undefined);
    getMyPermissions(orgId).then(setPerms).catch(() => undefined);
  }, [orgId, loadSites]);

  const canManage = perms.includes('land:manage');
  const selected = plots?.find((p) => p.id === selectedId) ?? null;
  const total = useMemo(() => (plots ?? []).reduce((sum, p) => sum + Number(p.guideline_value ?? 0), 0), [plots]);

  const reset = useCallback(() => { setDrawing(false); setPoints([]); setEditing(null); }, []);
  const show = useCallback((next: Panel) => { reset(); setPanel(next); }, [reset]);
  const select = useCallback((p: Plot, move: boolean) => {
    reset();
    setSelectedId(p.id);
    setPanel('details');
    if (move) setTarget({ plot: p, at: Date.now() });
  }, [reset]);
  const onSelect = useCallback((id: string) => { reset(); setSelectedId(id); setPanel('details'); }, [reset]);
  const onPoint = useCallback((p: Point) => setPoints((all) => (panel === 'site' ? [p] : [...all, p])), [panel]);

  function changed(p: Plot) { setPlots((all) => (all ?? []).map((x) => (x.id === p.id ? p : x))); }
  async function saved(p: Plot) {
    setQuery('');
    await load('');
    select(p, true);
  }
  async function saveSite() {
    if (!siteProject || !points[0]) return;
    try {
      await setProjectSite(orgId, siteProject, points[0][1], points[0][0]);
      await loadSites();
      show('list');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the location'); }
  }

  return (
    <section className="land-page">
      <div className="land-top">
        <h1>Land map</h1>
        <select className="bc-input" aria-label="Go to a place" value="" onChange={(e) => {
          const p = PLACES.find((x) => x.name === e.target.value);
          if (p) setTarget({ ...p, at: Date.now() });
        }}>
          <option value="" disabled>Go to a place</option>
          {PLACES.map((p) => <option key={p.name}>{p.name}</option>)}
        </select>
        <select className="bc-input" aria-label="Colour plots by" value={colourBy} onChange={(e) => setColourBy(e.target.value as ColourBy)}>
          <option value="owner">Colour by owner type</option>
          <option value="use">Colour by land use</option>
          <option value="status">Colour by verification</option>
        </select>
        <button className="bc-btn land-plain" aria-pressed={tilted} onClick={() => setTilted(!tilted)}>{tilted ? 'Flat view' : '3D view'}</button>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      <div className="land-grid">
        <div>
          <LandMap plots={plots ?? []} sites={sites} selectedId={selectedId} colourBy={colourBy} target={target}
            drawing={drawing} points={points} onPoint={onPoint} onSelect={onSelect} tilted={tilted} />
          <ul className="land-legend">
            {Object.entries(COLOURS[colourBy]).map(([k, [c, l]]) => <li key={k}><span style={{ background: c }} />{l}</li>)}
          </ul>
        </div>
        <aside className="bc-card land-panel">
          {panel !== 'list' && <button className="land-link" onClick={() => { show('list'); setSelectedId(null); }}>Back to all plots</button>}
          {panel === 'list' && <>
            <input className="bc-input" type="search" aria-label="Search plots" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={perms.includes('land:owner') ? 'Survey, patta, village or owner' : 'Survey, patta, village or street'} />
            <div className="land-row" style={{ margin: '12px 0' }}>
              {canManage && <button className="bc-btn" onClick={() => { show('form'); }}>Add a plot</button>}
              {canManage && <button className="bc-btn land-plain" onClick={() => show('import')}>Import</button>}
              <button className="bc-btn land-plain" onClick={() => { setSelectedId(null); show('rates'); }}>Guideline values</button>
              {perms.includes('project:update') && <button className="bc-btn land-plain" onClick={() => { show('site'); setDrawing(true); }}>Place a project</button>}
            </div>
            {plots === null ? <p className="bc-muted">Loading…</p> : plots.length === 0 ? (
              <p className="bc-muted">{query ? 'No plots match.' : 'No plots yet. Add one from its patta, or import a list.'}</p>
            ) : <>
              <p className="bc-muted">{truncated ? 'First ' : ''}{plots.length} {plots.length === 1 ? 'plot' : 'plots'}{total > 0 && `, guideline value ${rupees(total)}`}</p>
              <ul className="land-list">
                {plots.slice(0, 200).map((p) => (
                  <li key={p.id}><button onClick={() => select(p, true)}>
                    <strong>{p.label ?? `Survey ${surveyNo(p)}`}</strong>
                    <span>{p.label && `Survey ${surveyNo(p)}, `}{p.village} · {area(p.extent_sqm)}</span>
                    <span>{p.guideline_value ? rupees(p.guideline_value) : 'No guideline value'} · {STATUS[p.record_status]}</span>
                  </button></li>
                ))}
              </ul>
              {plots.length > 200 && <p className="bc-muted">Search to see the others in this list. All of them are on the map.</p>}
            </>}
          </>}
          {panel === 'details' && (selected
            ? <PlotDetails key={selected.id} orgId={orgId} plot={selected} canManage={canManage} onChanged={changed} onAddRate={() => show('rates')}
                onEdit={() => { show('form'); setEditing(selected); }}
                onDeleted={() => { setSelectedId(null); show('list'); void load(query.trim()); }} />
            : <p className="bc-muted">This plot is no longer in the list.</p>)}
          {panel === 'form' && <PlotForm key={editing?.id ?? 'new'} orgId={orgId} plot={editing} projects={projects} points={points} drawing={drawing}
            setDrawing={setDrawing} setPoints={setPoints} onSaved={(p) => void saved(p)} onCancel={() => show(editing ? 'details' : 'list')} />}
          {panel === 'rates' && <RatesPanel orgId={orgId} canManage={canManage} from={selected} onChanged={() => void load(query.trim())} />}
          {panel === 'import' && <ImportPanel orgId={orgId} onChanged={() => void load(query.trim())} />}
          {panel === 'site' && (
            <div className="land-form">
              <h2>Place a project</h2>
              <label><span className="bc-label">Project</span>
                <select className="bc-input" value={siteProject} onChange={(e) => setSiteProject(e.target.value)}>
                  <option value="">Choose a project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <p>{points[0] ? `Marked at ${points[0][1].toFixed(5)}, ${points[0][0].toFixed(5)}. Click again to move it.` : 'Click the site on the map.'}</p>
              <button className="bc-btn" disabled={!siteProject || !points[0]} onClick={() => void saveSite()}>Save location</button>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
