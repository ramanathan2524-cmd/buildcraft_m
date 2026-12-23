'use client';

import { useState, type ReactNode } from 'react';
import type { BuildingPlan } from '@/lib/api';
import { rupees } from '../land/format';
import { VERDICT } from './Results';

const MOST = 4;
const QUALITY = { basic: 'Basic', standard: 'Standard', premium: 'Premium' };
const count = (n: number) => Math.round(n).toLocaleString('en-IN');

/** Saved plans side by side. The best value in a row is marked when the plans differ. */
export function Compare({ plans, onOpen, onClose }: { plans: BuildingPlan[]; onOpen: (p: BuildingPlan) => void; onClose: () => void }) {
  const ready = plans.filter((p) => p.summary);
  const [ids, setIds] = useState<string[]>(() => ready.slice(0, 3).map((p) => p.id));
  const shown = ready.filter((p) => ids.includes(p.id));
  const toggle = (id: string) => setIds((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));

  const rows: { label: string; show: (p: BuildingPlan) => ReactNode; least?: (p: BuildingPlan) => number }[] = [
    { label: 'Likely cost', show: (p) => <strong>{rupees(p.total ?? 0)}</strong>, least: (p) => p.total ?? 0 },
    { label: 'Cost per sq ft', show: (p) => `₹${count(p.summary!.perSqft)}`, least: (p) => Math.round(p.summary!.perSqft) },
    { label: 'Built-up area', show: (p) => `${count(p.summary!.builtUpSqft)} sq ft` },
    { label: 'Homes', show: (p) => p.input.homes },
    { label: 'Floors', show: (p) => p.input.floors.length },
    { label: 'Finish', show: (p) => QUALITY[p.input.quality] },
    { label: 'Building work', show: (p) => rupees(p.summary!.buildingTotal), least: (p) => Math.round(p.summary!.buildingTotal) },
    { label: 'Extras', show: (p) => rupees(p.summary!.extrasTotal), least: (p) => Math.round(p.summary!.extrasTotal) },
    { label: 'Fees and allowances', show: (p) => rupees(p.summary!.chargesTotal), least: (p) => Math.round(p.summary!.chargesTotal) },
    { label: 'Build time', show: (p) => `${p.summary!.months} months`, least: (p) => p.summary!.months },
    { label: 'FSI used', show: (p) => `${p.summary!.fsiUsed} of ${p.summary!.fsiNormal}` },
    { label: 'Rules', show: (p) => (p.summary!.rulesBroken.length ? <span className="plan-broken">Not met: {p.summary!.rulesBroken.join(', ')}</span> : VERDICT[p.verdict ?? 'ok'].label) },
  ];
  return (
    <section className="bc-card plan-compare" aria-label="Compare plans">
      <div className="plan-head"><h2>Compare plans</h2><button className="bc-btn plan-plain" onClick={onClose}>Close</button></div>
      <div className="plan-ticks plan-row">
        {ready.map((p) => (
          <label key={p.id}><input type="checkbox" checked={ids.includes(p.id)} disabled={!ids.includes(p.id) && ids.length >= MOST} onChange={() => toggle(p.id)} /> {p.name}</label>
        ))}
      </div>
      {shown.length < 2 ? <p className="plan-note">Choose at least two plans.</p> : (
        <div className="plan-scroll">
          <table className="plan-table">
            <thead><tr><td />{shown.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const values = r.least ? shown.map(r.least) : [];
                const best = values.length && new Set(values).size > 1 ? Math.min(...values) : null;
                return (
                  <tr key={r.label}><th scope="row">{r.label}</th>
                    {shown.map((p) => <td key={p.id}>{r.show(p)}{best != null && r.least!(p) === best && <small className="plan-best">Lowest</small>}</td>)}
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td />{shown.map((p) => <td key={p.id}><button className="bc-btn plan-plain" onClick={() => onOpen(p)}>Open</button></td>)}</tr></tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
