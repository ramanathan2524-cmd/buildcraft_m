/**
 * Pure helpers for proposals — decimal-safe line/total maths and the status
 * state machine. Kept free of db so they unit-test directly.
 */

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

export interface LineInput {
  quantity: number;
  rate: number;
}

export interface Totals {
  subtotal: number;
  taxAmount: number;
  total: number;
}

/** amount = qty × rate per line (round4); subtotal = Σ amounts; tax = subtotal × pct%. */
export function computeTotals(items: LineInput[], taxPercent: number): Totals {
  const subtotal = round4(items.reduce((s, i) => s + round4(i.quantity * i.rate), 0));
  const taxAmount = round4((subtotal * taxPercent) / 100);
  return { subtotal, taxAmount, total: round4(subtotal + taxAmount) };
}

/** Items may be edited only while the proposal is a draft. */
export function isDraft(status: string): boolean {
  return status === 'draft';
}

const DECISIONS: Record<string, string> = {
  accept: 'accepted',
  reject: 'rejected',
  withdraw: 'withdrawn',
};

/** The status a decision moves a SENT proposal to, or null if not a decision. */
export function decisionTarget(decision: string): string | null {
  return DECISIONS[decision] ?? null;
}

/** A proposal can be revised back to draft from these states. */
export function canRevise(status: string): boolean {
  return status === 'sent' || status === 'rejected' || status === 'withdrawn';
}

/** True once a sent proposal's validity date has passed (computed, not stored). */
export function isExpired(status: string, validUntil: string | null, today: string): boolean {
  return status === 'sent' && validUntil !== null && validUntil < today;
}

/**
 * Whether a proposal may be converted to a project estimate: it must be
 * ACCEPTED (the client agreed) and not already converted. Returns a reason
 * string when it may not, else null.
 */
export function convertError(status: string, convertedEstimateId: string | null): string | null {
  if (status !== 'accepted') return 'Only an accepted proposal can be converted to an estimate';
  if (convertedEstimateId) return 'This proposal has already been converted to an estimate';
  return null;
}
