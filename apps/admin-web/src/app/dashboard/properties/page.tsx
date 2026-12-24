'use client';

import { useEffect, useMemo, useState } from 'react';
import { deleteProperty, listProperties, saveProperty, type AreaUnit, type ProjectSite, type PropertyInput, type PropertyKind, type PropertyLead, type PropertyStage } from '@/lib/api';
import { SQM, UNIT_LABEL, area, day, rupees } from '../land/format';
import { LandMap, type MapTarget } from '../land/LandMap';
import { useOrg } from '../OrgProvider';
import { money, numberOf, problem, today } from '../studio';
import '../land/land.css';
import '../studio.css';

const STAGES: Record<PropertyStage, string> = { new: 'New', visited: 'Visited', papers: 'Checking papers', negotiating: 'Bargaining', bought: 'Bought', dropped: 'Dropped' };
const KINDS: Record<PropertyKind, string> = { plot: 'Plot', house: 'House', flat: 'Flat', building: 'Building', shop: 'Shop', farm_land: 'Farm land' };
const NONE: never[] = [];
const perSqft = (perSqm: number) => perSqm * SQM.sqft;
const inputOf = (p: PropertyLead): PropertyInput => ({
  title: p.title, kind: p.kind, stage: p.stage, district: p.district, village: p.village, surveyNo: p.survey_no, askingPrice: p.asking_price, extentSqm: p.extent_sqm, lat: p.lat, lng: p.lng,
  contactName: p.contact_name, contactPhone: p.contact_phone, link: p.link, nextStep: p.next_step, nextOn: p.next_on, papers: p.papers, note: p.note,
});
const blank: PropertyInput = {
  title: '', kind: 'plot', stage: 'new', district: 'Chennai', village: '', surveyNo: null, askingPrice: null, extentSqm: null, lat: null, lng: null,
  contactName: null, contactPhone: null, link: null, nextStep: null, nextOn: null, note: null,
};

/** "₹2,100 a sq ft, 40% above the guideline value" and so on. */
function priceNotes(p: PropertyLead): string[] {
  if (!p.asking_price || !p.extent_sqm) return [];
  const rate = p.asking_price / p.extent_sqm;
  const against = (other: number, what: string) => {
    const pct = Math.round((rate / other - 1) * 100);
    return pct === 0 ? `Same as ${what}` : `${Math.abs(pct)}% ${pct > 0 ? 'above' : 'below'} ${what}`;
  };
  return [
    `${money(Math.round(perSqft(rate)))} a sq ft`,
    ...(p.guideline_per_sqm ? [`${against(p.guideline_per_sqm, 'the guideline value')} (${money(Math.round(perSqft(p.guideline_per_sqm)))} a sq ft)`] : []),
    ...(p.others_per_sqm ? [`${against(p.others_per_sqm, `the average of ${p.others} others here`)}`] : []),
  ];
}

export default function PropertiesPage() {
  const { activeOrg } = useOrg();
  const orgId = activeOrg?.id;
  const [all, setAll] = useState<PropertyLead[] | null>(null);
  const [stage, setStage] = useState<'live' | PropertyStage>('live');
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PropertyInput | null>(null);
  const [target, setTarget] = useState<MapTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    let live = true;
    setAll(null);
    listProperties(orgId).then((p) => live && setAll(p)).catch((e) => live && setError(problem(e)));
    return () => { live = false; };
  }, [orgId]);

  const shown = useMemo(() => all?.filter((p) => (stage === 'live' ? p.stage !== 'dropped' && p.stage !== 'bought' : p.stage === stage)) ?? [], [all, stage]);
  const pins = useMemo<ProjectSite[]>(() => shown.flatMap((p) => (p.lat != null && p.lng != null ? [{ id: p.id, project_id: p.id, project_name: p.title, status: '', name: p.title, lat: p.lat, lng: p.lng }] : [])), [shown]);
  const points = useMemo<[number, number][]>(() => (draft?.lat != null && draft.lng != null ? [[draft.lng, draft.lat]] : NONE), [draft?.lat, draft?.lng]);
  if (!orgId) return <p className="bc-muted">Select an organization first.</p>;
  const open = all?.find((p) => p.id === openId) ?? null;
  const show = (p: PropertyLead) => { setOpenId(p.id); setDraft(null); if (p.lat != null && p.lng != null) setTarget({ center: [p.lng, p.lat], zoom: 15, at: Date.now() }); };
  const save = async (v: PropertyInput, was: PropertyLead | null) => {
    setBusy(true);
    setError(null);
    try { const r = await saveProperty(orgId, v, was ?? undefined); setAll(r.properties); setOpenId(r.id); setDraft(null); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  };

  return (
    <section className="st" style={{ maxWidth: 1320 }}>
      <div className="st-head">
        <div><h1>Property radar</h1><p>Properties you may buy, how their price compares, and what to do next.</p></div>
        <div className="st-row">
          <label><span className="bc-label">Show</span><select className="bc-input" value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}><option value="live">Still deciding</option>{Object.entries(STAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {!draft && <button className="bc-btn" onClick={() => { setOpenId(null); setDraft(blank); }}>Add property</button>}
        </div>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      <div className="st-split">
        <div>
          <LandMap plots={NONE} sites={pins} selectedId={null} colourBy="owner" target={target} drawing={!!draft} points={points} tilted={false}
            onSelect={() => undefined} onPoint={([lng, lat]) => setDraft((d) => d && { ...d, lat, lng })} />
          {draft && <p className="st-soft">{draft.lat == null ? 'Click the map to mark where it is.' : 'Marked. Click again to move it.'}</p>}
        </div>
        <div className="st-stack">
          {draft ? <PropertyForm key={openId ?? 'new'} value={draft} busy={busy} onChange={setDraft} onCancel={() => setDraft(null)} onSave={(v) => void save(v, open)} onError={setError} />
            : open ? <Details p={open} busy={busy} onBack={() => setOpenId(null)} onEdit={() => setDraft(inputOf(open))} onSave={(patch) => void save({ ...inputOf(open), ...patch }, open)}
              onDelete={async () => {
                if (!window.confirm(`Delete "${open.title}"? This cannot be undone. To keep it for later, mark it Dropped.`)) return;
                setBusy(true);
                try { setAll(await deleteProperty(orgId, open.id)); setOpenId(null); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
              }} />
              : (
                <div className="st-pick">
                  {!all && !error && <p className="bc-muted">Loading…</p>}
                  {all && shown.length === 0 && <p className="st-soft">{all.length ? 'None at this stage.' : 'Nothing here yet. Add a property someone has offered you, or one you saw for sale.'}</p>}
                  {shown.map((p) => (
                    <button key={p.id} onClick={() => show(p)}>
                      <span><strong>{p.title}</strong><small>{p.village}{p.asking_price && `, ${rupees(p.asking_price)}`}</small>
                        {p.next_on && p.stage !== 'dropped' && <small style={p.next_on < today() ? { color: '#a32d20', fontWeight: 600 } : undefined}>{p.next_step || 'Next step'}, {day(p.next_on)}</small>}</span>
                      <span className="st-tag">{STAGES[p.stage]}</span>
                    </button>
                  ))}
                </div>
              )}
        </div>
      </div>
    </section>
  );
}

function Details({ p, busy, onBack, onEdit, onSave, onDelete }: { p: PropertyLead; busy: boolean; onBack: () => void; onEdit: () => void; onSave: (v: Partial<PropertyInput>) => void; onDelete: () => void }) {
  const notes = priceNotes(p);
  return (
    <div className="bc-card st-stack">
      <button className="st-link" style={{ justifySelf: 'start' }} onClick={onBack}>Back to the list</button>
      <div><h2 style={{ margin: 0 }}>{p.title}</h2><small>{KINDS[p.kind]} in {p.village}, {p.district}{p.survey_no && `. Survey no. ${p.survey_no}`}</small></div>
      <div>
        <strong style={{ fontSize: 24 }}>{p.asking_price ? rupees(p.asking_price) : 'Price not known'}</strong>{p.extent_sqm && <span> for {area(p.extent_sqm)}</span>}
        {notes.map((n) => <div key={n}>{n}</div>)}
        {p.asking_price && p.extent_sqm && !p.guideline_per_sqm && <small>No guideline value recorded for {p.village}. Add it under Land map to compare.</small>}
      </div>
      <label><span className="bc-label">Stage</span><select className="bc-input" disabled={busy} value={p.stage} onChange={(e) => onSave({ stage: e.target.value as PropertyStage })}>{Object.entries(STAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      {(p.next_step || p.next_on) && <p style={{ margin: 0 }}><strong>Next:</strong> {p.next_step}{p.next_on && ` on ${day(p.next_on)}`}{p.next_on && p.next_on < today() && <span className="st-tag bad" style={{ marginLeft: 8 }}>Late</span>}</p>}
      <div><h3>Papers, {p.papers.filter((x) => x.done).length} of {p.papers.length} seen</h3>
        <ul className="st-list">{p.papers.map((x, k) => <li key={k} style={{ padding: '7px 0' }}><label><input type="checkbox" disabled={busy} checked={x.done} onChange={(e) => onSave({ papers: p.papers.map((y, j) => (j === k ? { ...y, done: e.target.checked } : y)) })} /> {x.name}</label></li>)}</ul></div>
      {(p.contact_name || p.contact_phone) && <p style={{ margin: 0 }}>{p.contact_name} {p.contact_phone && <a href={`tel:${p.contact_phone.replace(/[^+\d]/g, '')}`}>{p.contact_phone}</a>}</p>}
      {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer">Open the advert</a>}
      {p.note && <p style={{ margin: 0 }}>{p.note}</p>}
      <div className="st-row"><button className="bc-btn st-plain" onClick={onEdit}>Edit</button><button className="bc-btn st-danger" disabled={busy} onClick={onDelete}>Delete</button></div>
    </div>
  );
}

function PropertyForm({ value: v, busy, onChange, onSave, onCancel, onError }: {
  value: PropertyInput; busy: boolean; onChange: (v: PropertyInput) => void; onSave: (v: PropertyInput) => void; onCancel: () => void; onError: (m: string) => void;
}) {
  const [price, setPrice] = useState(v.askingPrice == null ? '' : String(v.askingPrice));
  const [unit, setUnit] = useState<AreaUnit>('sqft');
  const [size, setSize] = useState(v.extentSqm == null ? '' : String(Math.round((v.extentSqm / SQM.sqft) * 100) / 100));
  const field = (key: 'title' | 'district' | 'village' | 'surveyNo' | 'contactName' | 'contactPhone' | 'link' | 'nextStep' | 'note', label: string, max: number, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label><span className="bc-label">{label}</span><input className="bc-input" maxLength={max} value={v[key] ?? ''} onChange={(e) => onChange({ ...v, [key]: e.target.value })} {...more} /></label>
  );
  return (
    <form className="bc-card st-fields" onSubmit={(e) => {
      e.preventDefault();
      const askingPrice = numberOf(price);
      const extent = numberOf(size);
      if (Number.isNaN(askingPrice) || Number.isNaN(extent) || askingPrice === 0 || extent === 0) { onError('Enter the price and size as numbers.'); return; }
      onSave({ ...v, askingPrice, extentSqm: extent == null ? null : extent * SQM[unit] });
    }}>
      {field('title', 'Name', 160, { required: true, autoFocus: true, placeholder: 'Corner plot near the lake' })}
      <label><span className="bc-label">Type</span><select className="bc-input" value={v.kind} onChange={(e) => onChange({ ...v, kind: e.target.value as PropertyKind })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {field('district', 'District', 80, { required: true })}
      {field('village', 'Village or area', 120, { required: true })}
      <label><span className="bc-label">Asking price (₹)</span><input className="bc-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
      <label><span className="bc-label">Size</span><span style={{ display: 'flex', gap: 6 }}><input className="bc-input" inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />
        <select className="bc-input" aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as AreaUnit)}>{(Object.keys(UNIT_LABEL) as AreaUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select></span></label>
      {field('surveyNo', 'Survey no.', 60)}
      {field('contactName', 'Seller or broker', 160)}
      {field('contactPhone', 'Phone', 40, { type: 'tel' })}
      {field('link', 'Link to the advert', 500, { type: 'url', placeholder: 'https://' })}
      {field('nextStep', 'Next step', 300, { placeholder: 'Visit with the surveyor' })}
      <label><span className="bc-label">By when</span><input className="bc-input" type="date" value={v.nextOn ?? ''} onChange={(e) => onChange({ ...v, nextOn: e.target.value || null })} /></label>
      <div className="st-wide">{field('note', 'Note', 2000)}</div>
      <div className="st-row st-wide"><button className="bc-btn" disabled={busy}>Save property</button><button type="button" className="bc-btn st-plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
