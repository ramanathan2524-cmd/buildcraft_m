'use client';

import { useState } from 'react';
import type { BuildingResult, CheckStatus } from '@/lib/api';
import { rupees } from '../land/format';
import { Timeline } from './Timeline';

const full = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const count = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });
export const VERDICT = {
  ok: { mark: '✓', label: 'Fits the rules' },
  confirm: { mark: '?', label: 'Fits, with points to confirm' },
  fix: { mark: '!', label: 'Breaks a rule' },
};
const STATUS: Record<CheckStatus, { mark: string; heading: string }> = {
  fix: { mark: '!', heading: 'Change the design' },
  confirm: { mark: '?', heading: 'Confirm with the authority' },
  include: { mark: '+', heading: 'Include in the design' },
  ok: { mark: '✓', heading: 'Meets the rules' },
};
const TABS = { cost: 'Cost', rules: 'Rules', timeline: 'Time and money', materials: 'Materials' };

export function Results({ result, stale, startMonth }: { result: BuildingResult; stale: boolean; startMonth: string }) {
  const [tab, setTab] = useState<keyof typeof TABS>('cost');
  const { cost, rules } = result;
  const fixes = rules.checks.filter((c) => c.status === 'fix').length;
  return (
    <div className={`plan-result${stale ? ' stale' : ''}`}>
      <div className="plan-hero">
        <span>Likely cost to build</span>
        <strong>{rupees(cost.total)}</strong>
        <span>Between {rupees(cost.lowTotal)} and {rupees(cost.highTotal)}</span>
        <dl>
          <div><dt>Per sq ft</dt><dd>{full(cost.perSqft)}</dd></div>
          <div><dt>Built-up area</dt><dd>{count(Math.round(cost.builtUpSqft))} sq ft</dd></div>
          <div><dt>FSI used</dt><dd>{rules.fsi.used} of {rules.fsi.normal}</dd></div>
        </dl>
        <button className={`plan-verdict ${rules.verdict}`} onClick={() => setTab('rules')}>
          <i aria-hidden>{VERDICT[rules.verdict].mark}</i>{fixes ? `${fixes} ${fixes === 1 ? 'rule is' : 'rules are'} not met` : VERDICT[rules.verdict].label}
        </button>
      </div>
      <div className="plan-tabs" role="tablist" aria-label="Results">
        {Object.entries(TABS).map(([k, label]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="plan-panel" onClick={() => setTab(k as keyof typeof TABS)}>{label}</button>
        ))}
      </div>
      <div id="plan-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'cost' && <Cost cost={cost} />}
        {tab === 'rules' && <Rules rules={rules} />}
        {tab === 'timeline' && <Timeline timeline={result.timeline} startMonth={startMonth} />}
        {tab === 'materials' && <Materials cost={cost} />}
      </div>
    </div>
  );
}

function Cost({ cost }: { cost: BuildingResult['cost'] }) {
  const max = Math.max(...cost.lines.map((l) => l.amount));
  const groups = [['building', 'Building work', cost.buildingTotal], ['extras', 'Extras', cost.extrasTotal], ['charges', 'Fees and allowances', cost.chargesTotal]] as const;
  return (
    <>
      {groups.map(([key, title, total]) => total > 0 && (
        <table key={key} className="plan-bars">
          <caption><span>{title}</span><span>{full(total)}</span></caption>
          <tbody>
            {cost.lines.filter((l) => l.group === key).map((l) => (
              <tr key={l.label} title={l.unit === 'lump sum' ? undefined : `${count(l.quantity)} ${l.unit} at ${full(l.rate)}`}>
                <th scope="row">{l.label}</th>
                <td className="plan-track"><div style={{ width: `${Math.max(1, (l.amount / max) * 100)}%` }} /></td>
                <td>{full(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <h3>Not in this total</h3>
      <ul>{cost.notIncluded.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="plan-note">This is an early budget, not a quotation. Set your firm&apos;s own rates to make it closer to what you pay.</p>
    </>
  );
}

function Rules({ rules }: { rules: BuildingResult['rules'] }) {
  return (
    <>
      {(['fix', 'confirm', 'include', 'ok'] as const).map((s) => {
        const checks = rules.checks.filter((c) => c.status === s);
        return checks.length > 0 && (
          <section key={s} className={`plan-checks ${s}`}>
            <h3>{STATUS[s].heading}</h3>
            <ul>
              {checks.map((c) => (
                <li key={c.key}><i aria-hidden>{STATUS[s].mark}</i><div><strong>{c.title}</strong><p>{c.detail}</p><small>{c.rule}</small></div></li>
              ))}
            </ul>
          </section>
        );
      })}
      <h3>Check at the site</h3>
      <ul>{rules.siteChecks.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="plan-note">Approval: {rules.authority}. {rules.notice}</p>
    </>
  );
}

function Materials({ cost }: { cost: BuildingResult['cost'] }) {
  return (
    <>
      <table className="plan-table">
        <thead><tr><th scope="col">Material</th><th scope="col">Quantity</th><th scope="col">Rate</th><th scope="col">Amount</th></tr></thead>
        <tbody>
          {cost.materials.map((m) => (
            <tr key={m.label}><th scope="row">{m.label}</th><td>{count(m.quantity)} {m.unit === 'brick' ? '' : m.unit === 'bag' ? 'bags' : m.unit}</td><td>{full(m.rate)}</td><td>{full(m.amount)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="plan-note">For planning purchases. These amounts are already inside the building work, so do not add them again. Quantities follow common thumb rules per sq ft: use the structural drawings before you order.</p>
    </>
  );
}
