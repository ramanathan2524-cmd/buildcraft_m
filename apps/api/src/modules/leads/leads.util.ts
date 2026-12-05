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

// ── Follow-up reminders (0071) ──────────────────────────────────────────────

/** A lead is still being pursued (not won/lost) in these stages. */
export const ACTIVE_LEAD_STAGES = ['new', 'qualified', 'proposal'] as const;

export function isActiveLeadStage(stage: string): boolean {
  return (ACTIVE_LEAD_STAGES as readonly string[]).includes(stage);
}

/**
 * Whether a follow-up may be scheduled on a lead: only while it is still being
 * pursued (a won/lost lead is closed). Returns a reason when it may not, else null.
 */
export function followUpError(stage: string): string | null {
  return isActiveLeadStage(stage) ? null : 'A follow-up can be scheduled only on an open lead';
}

export type FollowUpState = 'none' | 'overdue' | 'due' | 'upcoming';

/**
 * Classify a lead's next-follow-up instant relative to `now` (both ISO). A
 * follow-up on the same calendar day as `now` is `due`, an earlier day is
 * `overdue`, a later day is `upcoming`, and a missing one is `none`. Day
 * granularity so a follow-up set for "today" reads as due all day, not overdue
 * the moment its time passes.
 */
export function followUpState(nextFollowUpAt: string | null, now: string): FollowUpState {
  if (!nextFollowUpAt) return 'none';
  const day = nextFollowUpAt.slice(0, 10);
  const today = now.slice(0, 10);
  if (day < today) return 'overdue';
  if (day > today) return 'upcoming';
  return 'due';
}

/** True when a follow-up is due or overdue (it belongs on the "due now" worklist). */
export function isFollowUpDue(nextFollowUpAt: string | null, now: string): boolean {
  const s = followUpState(nextFollowUpAt, now);
  return s === 'due' || s === 'overdue';
}
