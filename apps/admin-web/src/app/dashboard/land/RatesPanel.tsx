'use client';

import { useCallback, useEffect, useState } from 'react';
import { addGuidelineRates, deleteGuidelineRate, importPlots, listGuidelineRates, type GuidelineRate, type GuidelineRateInput, type Plot } from '@/lib/api';
import { day, LAND_USES, UNIT_LABEL } from './format';
import { chunk, downloadTemplate, PLOT_COLUMNS, RATE_COLUMNS, readPlots, readRates } from './import';
import { PORTALS, Portal } from './PlotDetails';
import { Field, Options } from './PlotForm';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function RatesPanel({ orgId, canManage, from, onChanged }: { orgId: string; canManage: boolean; from: Plot | null; onChanged: () => void }) {
  const [rates, setRates] = useState<GuidelineRate[] | null>(null);
  const [f, setF] = useState<Record<string, string>>({
    district: from?.district ?? 'Chennai', village: from?.village ?? '', street: from?.street ?? '', surveyNo: '', subdivisionNo: '',
    landUse: '', rate: '', unit: 'sqft', effectiveFrom: '', sourceRef: `TNREGINET, looked up ${day(today())}`,
  });
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => listGuidelineRates(orgId).then(setRates).catch((e: Error) => setError(e.message)), [orgId]);
  useEffect(() => { void load(); }, [load]);
  const bind = (k: string) => ({
    className: 'bc-input', value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value }),
  });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const filled = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
      await addGuidelineRates(orgId, [{ ...filled, rate: Number(f.rate) } as unknown as GuidelineRateInput]);
      setF({ ...f, rate: '', surveyNo: '', subdivisionNo: '' });
      await load();
      onChanged();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not add the value'); }
  }

  return (
    <div>
      <h2>Guideline values</h2>
      <p className="bc-muted">Copy the figures from <Portal href={PORTALS.value}>TNREGINET</Portal>. Each plot uses the closest match: its survey number, then its street, then its village.</p>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {canManage && (
        <form onSubmit={add} className="land-form">
          <div className="land-two">
            <Field label="District"><input {...bind('district')} required /></Field>
            <Field label="Village"><input {...bind('village')} required /></Field>
            <Field label="Street (blank: whole village)"><input {...bind('street')} /></Field>
            <Field label="Survey number (optional)"><input {...bind('surveyNo')} /></Field>
            <Field label="Value (₹)"><input {...bind('rate')} type="number" min="0" step="any" required /></Field>
            <Field label="Per"><select {...bind('unit')}><Options of={UNIT_LABEL} /></select></Field>
            <Field label="Land use"><select {...bind('landUse')}><option value="">Any</option><Options of={LAND_USES} /></select></Field>
            <Field label="In force from"><input {...bind('effectiveFrom')} type="date" required /></Field>
          </div>
          <Field label="Source"><input {...bind('sourceRef')} required maxLength={300} /></Field>
          <button className="bc-btn">Add value</button>
        </form>
      )}
      {rates === null ? !error && <p className="bc-muted">Loading…</p> : rates.length === 0 ? <p className="bc-muted">No values yet.</p> : (
        <ul className="land-list">
          {rates.map((r) => (
            <li key={r.id} className="land-rate">
              <div>
                <strong>₹{Number(r.rate).toLocaleString('en-IN')} per {UNIT_LABEL[r.unit]}</strong>
                <div>{[r.survey_no && `Survey ${r.survey_no}${r.subdivision_no ? `/${r.subdivision_no}` : ''}`, r.street, r.village, r.district].filter(Boolean).join(', ')}{r.land_use && ` · ${LAND_USES[r.land_use]}`}</div>
                <div className="bc-muted">From {day(r.effective_from)} · {r.source_ref}</div>
              </div>
              {canManage && <button className="land-link" onClick={() => {
                if (window.confirm('Delete this guideline value? Plots using it will fall back to the next match.')) {
                  void deleteGuidelineRate(orgId, r.id).then(load).then(onChanged).catch((e: Error) => setError(e.message));
                }
              }}>Delete</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ImportPanel({ orgId, onChanged }: { orgId: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]);

  async function run(e: React.ChangeEvent<HTMLInputElement>, kind: 'plots' | 'rates') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true); setMessage(null); setErrors([]);
    let done = 0;
    try {
      const rows = kind === 'plots' ? readPlots(file.name, await file.text()) : readRates(await file.text());
      if (rows.length === 0) throw new Error('The file has no rows.');
      const failed: { row: number; message: string }[] = [];
      for (const part of chunk(rows)) {
        setMessage(`Importing ${part.from + 1} of ${rows.length}…`);
        if (kind === 'plots') {
          const r = await importPlots(orgId, part.rows);
          done += r.created;
          failed.push(...r.errors.map((x) => ({ ...x, row: x.row + part.from })));
        } else {
          await addGuidelineRates(orgId, part.rows as unknown as GuidelineRateInput[]);
          done += part.rows.length;
        }
      }
      setErrors(failed);
      setMessage(`${done} added${failed.length ? `, ${failed.length} skipped` : ''}.`);
    } catch (err) {
      setMessage(`${done ? `${done} added, then it stopped. ` : ''}${err instanceof Error ? err.message : 'The file could not be read'}`);
    } finally {
      setBusy(false);
      if (done) onChanged();
    }
  }

  return (
    <div className="land-form">
      <h2>Import</h2>
      <div className="land-box">
        <strong>Plots</strong>
        <p>A CSV file, or a GeoJSON file with plot outlines. Plots already in the register are skipped.</p>
        <input type="file" accept=".csv,.geojson,.json" disabled={busy} aria-label="Plots file" onChange={(e) => void run(e, 'plots')} />
        <p><button className="land-link" onClick={() => downloadTemplate('plots.csv', PLOT_COLUMNS, ['', 'Chennai', 'Guindy', 'Example village', 'Example street', '12', '1A', '', '', 'private', 'residential', '2400', 'sqft', '13.0000', '80.2000', 'Replace this row'])}>Download a CSV to fill in</button></p>
      </div>
      <div className="land-box">
        <strong>Guideline values</strong>
        <p>A CSV file. Dates are written as 2026-12-31.</p>
        <input type="file" accept=".csv" disabled={busy} aria-label="Guideline values file" onChange={(e) => void run(e, 'rates')} />
        <p><button className="land-link" onClick={() => downloadTemplate('guideline-values.csv', RATE_COLUMNS, ['Chennai', 'Example village', 'Example street', '', '', 'residential', '1', 'sqft', today(), 'Replace this row'])}>Download a CSV to fill in</button></p>
      </div>
      {message && <p role="status"><strong>{message}</strong></p>}
      {errors.length > 0 && <ul>{errors.slice(0, 50).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}{errors.length > 50 && <li>and {errors.length - 50} more</li>}</ul>}
    </div>
  );
}
