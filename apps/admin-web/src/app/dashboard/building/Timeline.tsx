import type { BuildingResult } from '@/lib/api';
import { rupees } from '../land/format';

const full = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** "Jan 2027" from the start month, or "Month 1" when none is set. */
function monthName(start: string, month: number): string {
  if (!/^\d{4}-\d{2}$/.test(start)) return `Month ${month}`;
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2 + month, 1)).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function Timeline({ timeline: t, startMonth }: { timeline: BuildingResult['timeline']; startMonth: string }) {
  const top = t.peak.amount || 1;
  const name = (m: number) => monthName(startMonth, m);
  const work = [...t.work].sort((a, b) => a.from - b.from || a.to - b.to);
  return (
    <div className="plan-time">
      <dl>
        <div><dt>Build time</dt><dd>{t.months} month{t.months === 1 ? '' : 's'}</dd></div>
        <div><dt>Most needed in one month</dt><dd>{rupees(t.peak.amount)} <small>{name(t.peak.month)}</small></dd></div>
        {t.loan && <div><dt>Loan EMI after building</dt><dd>{full(t.loan.emi)} <small>for {t.loan.years} years</small></dd></div>}
      </dl>

      <h3>Money needed each month</h3>
      {t.loan && <p className="plan-legend"><span><i className="own" />Own money</span><span><i className="loan" />Loan</span></p>}
      <div className="plan-columns" role="img" aria-label={`Money needed each month. The most is ${rupees(t.peak.amount)} in ${name(t.peak.month)}. The table below has every month.`}>
        {t.payments.map((p) => {
          const loan = t.loan ? p.loan : 0;
          return (
            <div key={p.month} className="plan-column" tabIndex={-1}>
              <span className="plan-tip"><b>{name(p.month)}</b>{full(p.amount)}{loan > 1 && <small>{full(loan)} from the loan</small>}</span>
              {loan > 1 && <i className="loan" style={{ height: `${(loan / top) * 100}%` }} />}
              {p.amount - loan > 1 && <i className="own" style={{ height: `${((p.amount - loan) / top) * 100}%` }} />}
            </div>
          );
        })}
      </div>
      <div className="plan-ends"><span>{name(1)}</span>{t.months > 1 && <span>{name(t.months)}</span>}</div>

      <h3>Order of work</h3>
      <table className="plan-gantt">
        <tbody>
          {work.map((w) => (
            <tr key={w.label} title={full(w.amount)}>
              <th scope="row">{w.label}</th>
              <td><span className="plan-sr">{name(Math.floor(w.from) + 1)} to {name(Math.max(1, Math.ceil(w.to - 1e-9)))}</span>
                <div style={{ marginLeft: `${(w.from / t.months) * 100}%`, width: `${((w.to - w.from) / t.months) * 100}%` }} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {t.loan && (
        <>
          <h3>Loan</h3>
          <table className="plan-table"><tbody>
            <tr><th scope="row">Loan needed</th><td>{full(t.loan.amount)}</td></tr>
            <tr><th scope="row">Interest while building</th><td>{full(t.loan.interestWhileBuilding)}</td></tr>
            <tr><th scope="row">EMI at {t.loan.ratePct}%</th><td>{full(t.loan.emi)}</td></tr>
            <tr><th scope="row">All interest over the loan</th><td>{full(t.loan.totalInterest)}</td></tr>
          </tbody></table>
        </>
      )}

      <details>
        <summary>Month by month table</summary>
        <table className="plan-table">
          <thead><tr><th scope="col">Month</th><th scope="col">Needed</th>{t.loan && <th scope="col">From loan</th>}<th scope="col">Total so far</th></tr></thead>
          <tbody>{t.payments.map((p) => (
            <tr key={p.month}><th scope="row">{name(p.month)}</th><td>{full(p.amount)}</td>{t.loan && <td>{full(p.loan)}</td>}<td>{full(p.cumulative)}</td></tr>
          ))}</tbody>
        </table>
      </details>
      <p className="plan-note">A usual order of work, for planning money. Rain, approvals and labour change it. Your bank decides the loan amount and when it is paid out.</p>
    </div>
  );
}
