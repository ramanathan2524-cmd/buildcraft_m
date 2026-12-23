'use client';

import { useEffect, useState } from 'react';
import { getBuildingRates, saveBuildingRates, type BuildingRate } from '@/lib/api';

const GROUPS = { building: 'Building work', extras: 'Extras', charges: 'Fees and allowances', materials: 'Materials' };

export function RatesPanel({ orgId, city, cityName, canEdit, onSaved, onClose }: {
  orgId: string; city: string; cityName: string; canEdit: boolean; onSaved: () => void; onClose: () => void;
}) {
  const [rates, setRates] = useState<BuildingRate[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (r: BuildingRate[]) => { setRates(r); setValues(Object.fromEntries(r.map((x) => [x.key, String(x.value)]))); };
  useEffect(() => {
    let live = true;
    setRates(null);
    getBuildingRates(orgId, city).then((r) => live && show(r)).catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load the rates'));
    return () => { live = false; };
  }, [orgId, city]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!rates) return;
    setBusy(true);
    setError(null);
    try {
      const own = rates.filter((r) => values[r.key]?.trim() !== '' && Number(values[r.key]) !== r.starting).map((r) => [r.key, Number(values[r.key])]);
      show(await saveBuildingRates(orgId, city, Object.fromEntries(own)));
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the rates'); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="bc-card plan-rates">
      <div className="plan-head">
        <h2>Rates for {cityName}</h2>
        <button type="button" className="bc-btn plan-plain" onClick={onClose}>Close</button>
      </div>
      <p className="bc-muted">The starting rates come from public 2026 price guides and common practice. Replace them with what your firm pays. Clear a box to go back to the starting rate.</p>
      {!rates && !error && <p className="bc-muted">Loading rates…</p>}
      {rates && (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
        <fieldset key={g} disabled={!canEdit}>
          <legend>{GROUPS[g]}</legend>
          <div className="plan-fields">
            {rates.filter((r) => r.group === g).map((r) => (
              <label key={r.key}>
                <span className="bc-label">{r.label} ({r.unit === '%' ? '%' : r.unit === 'each' ? '₹ each' : `₹ per ${r.unit}`})</span>
                <input className="bc-input" type="number" min="0" step="any" value={values[r.key] ?? ''} placeholder={String(r.starting)}
                  onChange={(e) => setValues({ ...values, [r.key]: e.target.value })} />
                {Number(values[r.key]) !== r.starting && <small>Starting rate {r.starting.toLocaleString('en-IN')}</small>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {error && <p className="bc-error" role="alert">{error}</p>}
      {canEdit ? <button className="bc-btn" disabled={busy || !rates}>Save rates</button> : <p className="bc-muted">Only people who approve estimates can change rates.</p>}
    </form>
  );
}
