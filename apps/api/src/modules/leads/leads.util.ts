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
export function followUpState(nextFollowUpAt: string | Date | null, now: string): FollowUpState {
  if (!nextFollowUpAt) return 'none';
  // `next_follow_up_at` is a timestamptz, which the pg driver returns as a Date;
  // normalise to an ISO string so day-granular slicing works for either input.
  const iso = typeof nextFollowUpAt === 'string' ? nextFollowUpAt : nextFollowUpAt.toISOString();
  const day = iso.slice(0, 10);
  const today = now.slice(0, 10);
  if (day < today) return 'overdue';
  if (day > today) return 'upcoming';
  return 'due';
}

/** True when a follow-up is due or overdue (it belongs on the "due now" worklist). */
export function isFollowUpDue(nextFollowUpAt: string | Date | null, now: string): boolean {
  const s = followUpState(nextFollowUpAt, now);
  return s === 'due' || s === 'overdue';
}

// ── Win/loss analytics ───────────────────────────────────────────────────────

/** The minimal shape the analytics roll-up reads off each lead row. */
export interface LeadStatRow {
  stage: string;
  source: string | null;
  estimated_value: string | number;
  lost_reason: string | null;
}

export interface LeadSourceStat {
  source: string;
  count: number;
  won: number;
  lost: number;
  open: number;
  value: number; // total estimated value of every lead from this source
  wonValue: number; // won value only
  winRate: number | null; // won / (won + lost) as a 1-dp percentage; null if none closed
}

export interface LeadAnalytics {
  total: number;
  open: number;
  won: number;
  lost: number;
  closed: number; // won + lost
  winRate: number | null; // won / closed as a 1-dp percentage; null if nothing closed
  openValue: number; // Σ estimated_value over open stages (live pipeline)
  wonValue: number;
  lostValue: number;
  avgWonValue: number | null; // wonValue / won; null if nothing won
  bySource: LeadSourceStat[]; // most leads first, then source name
  lostReasons: { reason: string; count: number }[]; // most frequent first, then name
}

function money(n: number): number {
  return Math.round(n * 100) / 100;
}

/** num/den as a percentage to 1 dp, or null when den ≤ 0 (undefined rate). */
function ratePct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 10;
}

/**
 * Roll a set of leads into a win/loss read model: the funnel (open/won/lost),
 * the win rate (won over everything closed), the money in each bucket, a
 * per-source breakdown with its own win rate, and a tally of why leads were
 * lost. Pure and decimal-safe so it unit-tests without a database; the caller
 * supplies only the org's own rows (RLS already scopes them).
 */
export function summarizeLeadAnalytics(rows: LeadStatRow[]): LeadAnalytics {
  let open = 0;
  let won = 0;
  let lost = 0;
  let openValue = 0;
  let wonValue = 0;
  let lostValue = 0;
  const sources = new Map<string, { count: number; won: number; lost: number; open: number; value: number; wonValue: number }>();
  const reasons = new Map<string, number>();

  for (const r of rows) {
    const value = Number(r.estimated_value) || 0;
    const source = (r.source && r.source.trim()) || 'other';
    const s = sources.get(source) ?? { count: 0, won: 0, lost: 0, open: 0, value: 0, wonValue: 0 };
    s.count += 1;
    s.value += value;
    if (r.stage === 'won') {
      won += 1;
      wonValue += value;
      s.won += 1;
      s.wonValue += value;
    } else if (r.stage === 'lost') {
      lost += 1;
      lostValue += value;
      s.lost += 1;
      const reason = (r.lost_reason && r.lost_reason.trim()) || 'Unspecified';
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    } else {
      open += 1;
      openValue += value;
      s.open += 1;
    }
    sources.set(source, s);
  }

  const closed = won + lost;
  const bySource: LeadSourceStat[] = [...sources.entries()]
    .map(([source, s]) => ({
      source,
      count: s.count,
      won: s.won,
      lost: s.lost,
      open: s.open,
      value: money(s.value),
      wonValue: money(s.wonValue),
      winRate: ratePct(s.won, s.won + s.lost),
    }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
  const lostReasons = [...reasons.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  return {
    total: rows.length,
    open,
    won,
    lost,
    closed,
    winRate: ratePct(won, closed),
    openValue: money(openValue),
    wonValue: money(wonValue),
    lostValue: money(lostValue),
    avgWonValue: won > 0 ? money(wonValue / won) : null,
    bySource,
    lostReasons,
  };
}
