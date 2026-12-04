/**
 * Pure helpers for CRM leads — the stage state machine (excluding `won`, which
 * is reached only by conversion), the convert-eligible check, and the pipeline
 * probability weighting. Kept free of db so they unit-test directly.
 */

// Transitions allowed through the update endpoint. `won` is deliberately absent:
// a lead becomes won only by converting it to a project.
export const STAGE_TRANSITIONS: Record<string, string[]> = {
  new: ['qualified', 'lost'],
  qualified: ['proposal', 'new', 'lost'],
  proposal: ['qualified', 'lost'],
  lost: ['qualified'], // reopen
  won: [], // terminal
};

/** null if `from → to` is allowed (or a no-op), else a reason. */
export function stageTransitionError(from: string, to: string): string | null {
  if (from === to) return null;
  if (to === 'won') return 'A lead becomes won only by converting it to a project';
  const allowed = STAGE_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) return `Invalid stage transition: ${from} → ${to}`;
  return null;
}

/** A lead can be converted only from a live, non-terminal stage. */
export function canConvertFrom(stage: string): boolean {
  return stage === 'new' || stage === 'qualified' || stage === 'proposal';
}

/** Default win probability per stage, for weighted pipeline value. */
export const STAGE_PROBABILITY: Record<string, number> = {
  new: 0.1,
  qualified: 0.3,
  proposal: 0.6,
  won: 1,
  lost: 0,
};

export function weightedValue(stage: string, value: number): number {
  return Math.round(value * (STAGE_PROBABILITY[stage] ?? 0) * 100) / 100;
}
