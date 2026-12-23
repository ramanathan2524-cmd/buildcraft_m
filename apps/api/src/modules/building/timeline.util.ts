import type { PlanCost } from './cost.util';
import type { PlanInput } from './plan-rules.util';

/** When each kind of work happens, as a share of the whole build. A usual order, not a site programme. */
const WINDOWS: Record<string, [number, number]> = {
  'Foundation and earthwork': [0, 0.2],
  Basement: [0, 0.3],
  'Columns, beams and slabs': [0.12, 0.55],
  'Covered or stilt parking': [0.12, 0.4],
  'Walls and plastering': [0.35, 0.75],
  'Plumbing and bathrooms': [0.45, 0.9],
  Electrical: [0.45, 0.92],
  'Doors, windows and grills': [0.6, 0.9],
  'Flooring and tiles': [0.65, 0.92],
  Painting: [0.82, 1],
  'Waterproofing and site set-up': [0, 1],
  Lift: [0.7, 0.95],
  'Compound wall': [0.8, 1],
  'Water sump and rainwater harvesting': [0.15, 0.4],
  'Septic tank': [0.2, 0.4],
  'Solar panels': [0.9, 1],
};
/** Paid to the authorities before work starts, so all in the first month. */
const UPFRONT = ['Self-certification fee', 'Plan scrutiny fee (Rule 7)', 'Premium FSI', 'Shelter charge'];

export interface TimelineMonth { month: number; amount: number; cumulative: number; loan: number }
export interface PlanTimeline {
  months: number;
  /** The usual time for this size, used when the plan sets none. */
  suggestedMonths: number;
  work: { label: string; from: number; to: number; amount: number }[];
  payments: TimelineMonth[];
  peak: { month: number; amount: number };
  loan: { amount: number; emi: number; years: number; ratePct: number; interestWhileBuilding: number; totalInterest: number } | null;
}

/** A rough starting guess: five months, two for each floor, and more for a large area. */
export function suggestMonths(input: PlanInput, builtUpSqft: number): number {
  return Math.min(60, Math.round(5 + 2 * input.floors.length + Math.min(12, builtUpSqft / 5000)));
}

/** Monthly payment that clears a loan. */
export function emi(amount: number, ratePct: number, years: number): number {
  const n = years * 12;
  const r = ratePct / 1200;
  return r === 0 ? amount / n : (amount * r) / (1 - (1 + r) ** -n);
}

export function planTimeline(input: PlanInput, cost: PlanCost): PlanTimeline {
  const suggestedMonths = suggestMonths(input, cost.builtUpSqft);
  const months = input.months ?? suggestedMonths;
  const work = cost.lines.filter((l) => l.group !== 'charges').map((l) => {
    const [from, to] = WINDOWS[l.label] ?? [0, 1];
    return { label: l.label, from: from * months, to: to * months, amount: l.amount };
  });
  const amounts = new Array<number>(months).fill(0);
  for (const w of work) {
    for (let m = 0; m < months; m += 1) {
      const overlap = Math.min(w.to, m + 1) - Math.max(w.from, m);
      if (overlap > 0) amounts[m] += (w.amount * overlap) / (w.to - w.from);
    }
  }
  // Supervision, GST and the reserve follow the work. Government fees come first.
  const built = work.reduce((s, w) => s + w.amount, 0);
  const share = amounts.map((a) => (built ? a / built : 1 / months));
  for (const l of cost.lines.filter((x) => x.group === 'charges')) {
    if (UPFRONT.includes(l.label)) amounts[0] += l.amount;
    else for (let m = 0; m < months; m += 1) amounts[m] += l.amount * share[m];
  }

  const own = Math.min(input.ownMoney ?? cost.total, cost.total);
  let cumulative = 0;
  const payments = amounts.map((amount, m) => {
    const before = cumulative;
    cumulative += amount;
    return { month: m + 1, amount, cumulative, loan: Math.max(0, cumulative - Math.max(own, before)) };
  });
  const peak = payments.reduce((a, b) => (b.amount > a.amount ? b : a));

  let loan: PlanTimeline['loan'] = null;
  const amount = cost.total - own;
  if (amount > 1 && input.loanRatePct != null && input.loanYears) {
    const monthly = emi(amount, input.loanRatePct, input.loanYears);
    let drawn = 0;
    let interest = 0;
    // Money drawn in a month starts earning interest the month after.
    for (const p of payments) { interest += (drawn * input.loanRatePct) / 1200; drawn += p.loan; }
    loan = {
      amount, emi: monthly, years: input.loanYears, ratePct: input.loanRatePct, interestWhileBuilding: interest,
      totalInterest: monthly * input.loanYears * 12 - amount + interest,
    };
  }
  return { months, suggestedMonths, work, payments, peak: { month: peak.month, amount: peak.amount }, loan };
}
