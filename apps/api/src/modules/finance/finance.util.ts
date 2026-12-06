/**
 * Pure helpers for project budget health — decimal-safe utilisation maths and
 * the under/near/over classification. No NestJS/DB so they unit-test directly.
 */

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Default "near the limit" threshold (percent of budget consumed). */
export const DEFAULT_NEAR_THRESHOLD_PCT = 90;

export type BudgetStatus = 'no_budget' | 'under' | 'near' | 'over';

/** Percent of budget consumed (1 dp), or null when there is no budget to measure against. */
export function utilizationPct(budget: number, actual: number): number | null {
  if (budget <= 0) return null;
  return Math.round((actual / budget) * 1000) / 10;
}

/**
 * Classify a line's health. No budget → `no_budget` (spend is shown but there
 * is nothing to measure it against); actual over budget → `over`; at or past
 * the near threshold → `near`; otherwise `under`.
 */
export function budgetStatus(budget: number, actual: number, nearPct = DEFAULT_NEAR_THRESHOLD_PCT): BudgetStatus {
  if (budget <= 0) return 'no_budget';
  if (actual > budget) return 'over';
  const util = (actual / budget) * 100;
  return util >= nearPct ? 'near' : 'under';
}

/** A budget-vs-actual row as read from the DB (numbers may arrive as strings). */
export interface BudgetRow {
  cost_code_id: string;
  code: string;
  name: string;
  budget: number | string;
  actual: number | string;
}

export interface BudgetHealthLine {
  costCodeId: string;
  code: string;
  name: string;
  budget: number;
  actual: number;
  remaining: number;
  utilizationPct: number | null;
  status: BudgetStatus;
}

export function toBudgetHealthLine(row: BudgetRow, nearPct = DEFAULT_NEAR_THRESHOLD_PCT): BudgetHealthLine {
  const budget = round2(num(row.budget));
  const actual = round2(num(row.actual));
  return {
    costCodeId: row.cost_code_id,
    code: row.code,
    name: row.name,
    budget,
    actual,
    remaining: round2(budget - actual),
    utilizationPct: utilizationPct(budget, actual),
    status: budgetStatus(budget, actual, nearPct),
  };
}

export interface BudgetHealthSummary {
  budget: number;
  actual: number;
  remaining: number;
  utilizationPct: number | null;
  status: BudgetStatus;
  overCount: number;
  nearCount: number;
  noBudgetCount: number;
}

/** Roll the per-line health into project totals; the aggregate status is judged on the summed budget vs actual. */
export function summarizeBudgetHealth(lines: BudgetHealthLine[], nearPct = DEFAULT_NEAR_THRESHOLD_PCT): BudgetHealthSummary {
  const budget = round2(lines.reduce((s, l) => s + l.budget, 0));
  const actual = round2(lines.reduce((s, l) => s + l.actual, 0));
  return {
    budget,
    actual,
    remaining: round2(budget - actual),
    utilizationPct: utilizationPct(budget, actual),
    status: budgetStatus(budget, actual, nearPct),
    overCount: lines.filter((l) => l.status === 'over').length,
    nearCount: lines.filter((l) => l.status === 'near').length,
    noBudgetCount: lines.filter((l) => l.status === 'no_budget').length,
  };
}

/** Clamp a requested near-threshold into 1..100, falling back to the default. */
export function normalizeNearThreshold(value: number | string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_NEAR_THRESHOLD_PCT;
  return Math.min(100, Math.max(1, Math.round(n)));
}
