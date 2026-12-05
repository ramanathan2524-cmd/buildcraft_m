/**
 * Pure helpers for support tickets — the status state machine, the
 * resolve-needs-resolution rule, the internal-comment visibility split and the
 * first-response bookkeeping. Kept free of db so they unit-test directly.
 */

export const TICKET_TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['waiting', 'resolved', 'open'],
  waiting: ['in_progress', 'resolved'],
  resolved: ['closed', 'in_progress'], // reopen → in_progress
  closed: ['in_progress'], // reopen
};

/** null if `from → to` is allowed (or a no-op), else a human-readable reason. */
export function transitionError(from: string, to: string): string | null {
  if (from === to) return null;
  const allowed = TICKET_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) return `Invalid status transition: ${from} → ${to}`;
  return null;
}

/** Only resolving demands a resolution note; closing/cancelling does not. */
export function requiresResolution(to: string): boolean {
  return to === 'resolved';
}

/** Internal notes are visible only to agents (ticket:manage holders). */
export function visibleComments<T extends { internal: boolean }>(comments: T[], canSeeInternal: boolean): T[] {
  return canSeeInternal ? comments : comments.filter((c) => !c.internal);
}

/**
 * The first response is the first comment from someone other than the
 * requester, recorded once for SLA reporting.
 */
export function shouldStampFirstResponse(
  authorId: string,
  requesterId: string | null,
  firstResponseAt: string | null,
): boolean {
  return firstResponseAt === null && authorId !== requesterId;
}

// ── SLA timers ────────────────────────────────────────────────────────────────

export interface SlaTargets {
  /** Hours from creation within which an agent must first respond. */
  responseHours: number;
  /** Hours from creation within which the ticket must be resolved. */
  resolutionHours: number;
}

export type SlaPolicy = Record<string, SlaTargets>;

/**
 * Default first-response and resolution SLA windows per priority, in calendar
 * hours. Used when an org has configured no policy (or a partial one). An
 * unknown priority falls back to 'medium'.
 */
export const DEFAULT_SLA_POLICY: SlaPolicy = {
  urgent: { responseHours: 1, resolutionHours: 8 },
  high: { responseHours: 4, resolutionHours: 24 },
  medium: { responseHours: 8, resolutionHours: 72 },
  low: { responseHours: 24, resolutionHours: 168 },
};

/** Inclusive bounds an SLA window must stay within (also a DB check): 1h .. 1yr. */
export const SLA_HOURS_MIN = 1;
export const SLA_HOURS_MAX = 8760;

/** A stored sla_settings row (numbers may arrive as strings from pg). */
export interface SlaSettingsRow {
  urgent_response_hours: number | string;
  urgent_resolution_hours: number | string;
  high_response_hours: number | string;
  high_resolution_hours: number | string;
  medium_response_hours: number | string;
  medium_resolution_hours: number | string;
  low_response_hours: number | string;
  low_resolution_hours: number | string;
}

/** One field: the stored value when a valid in-bounds integer, else the default. */
function resolveHours(value: number | string | null | undefined, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < SLA_HOURS_MIN || n > SLA_HOURS_MAX) return fallback;
  return Math.round(n);
}

/** The effective policy for an org: its stored row, falling back to the defaults per field. */
export function slaPolicyFromRow(row: SlaSettingsRow | null | undefined): SlaPolicy {
  const d = DEFAULT_SLA_POLICY;
  if (!row) return { urgent: { ...d.urgent }, high: { ...d.high }, medium: { ...d.medium }, low: { ...d.low } };
  return {
    urgent: { responseHours: resolveHours(row.urgent_response_hours, d.urgent.responseHours), resolutionHours: resolveHours(row.urgent_resolution_hours, d.urgent.resolutionHours) },
    high: { responseHours: resolveHours(row.high_response_hours, d.high.responseHours), resolutionHours: resolveHours(row.high_resolution_hours, d.high.resolutionHours) },
    medium: { responseHours: resolveHours(row.medium_response_hours, d.medium.responseHours), resolutionHours: resolveHours(row.medium_resolution_hours, d.medium.resolutionHours) },
    low: { responseHours: resolveHours(row.low_response_hours, d.low.responseHours), resolutionHours: resolveHours(row.low_resolution_hours, d.low.resolutionHours) },
  };
}

export function slaTargets(priority: string, policy: SlaPolicy = DEFAULT_SLA_POLICY): SlaTargets {
  return policy[priority] ?? policy.medium ?? DEFAULT_SLA_POLICY.medium;
}

/**
 * The org's escalation grace period in hours, or null if escalation is disabled.
 * NULL/absent/non-positive/out-of-bounds/unparseable → null (disabled).
 */
export function escalationHoursFromRow(
  value: number | string | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < SLA_HOURS_MIN || n > SLA_HOURS_MAX) return null;
  return Math.round(n);
}

/**
 * Whether a breached SLA milestone has been overdue long enough to escalate.
 * `remainingMs` is the (signed) time to the due instant — negative while overdue
 * — so escalate once it is overdue by at least the grace period. A null
 * remaining (unknown) or a null/disabled grace never escalates.
 */
export function escalationDue(remainingMs: number | null, escalationHours: number | null): boolean {
  if (remainingMs === null || escalationHours === null) return false;
  return remainingMs <= -(escalationHours * 3_600_000);
}

export interface SlaStatus {
  responseHours: number;
  resolutionHours: number;
  responseDueAt: string | null;
  resolutionDueAt: string | null;
  /** Whether first response has happened (or, if not, is due in the future). */
  responded: boolean;
  resolved: boolean;
  responseBreached: boolean;
  resolutionBreached: boolean;
  /** Milliseconds left to the due time; negative means overdue/late. For a met
   *  target, the slack between the actual time and the due time. */
  responseRemainingMs: number | null;
  resolutionRemainingMs: number | null;
  /** Milliseconds the resolution clock has been paused (time spent `waiting`). */
  pausedMs: number;
}

export interface SlaInput {
  priority: string;
  created_at: string;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  status: string;
  /** Accumulated ms of COMPLETED `waiting` segments (may arrive as a pg string). */
  waiting_ms?: number | string | null;
  /** When the ticket entered `waiting` (null unless currently waiting). */
  waiting_since?: string | null;
}

/**
 * Total time the resolution SLA clock has been paused for a ticket: the banked
 * `waiting_ms` (completed segments) plus, if the ticket is `waiting` right now,
 * the still-open segment since `waiting_since`. Defensive against pg string
 * numbers, negatives, an unparseable timestamp and a non-finite `now`.
 */
export function pausedResolutionMs(
  t: Pick<SlaInput, 'waiting_ms' | 'waiting_since' | 'status'>,
  nowMs: number,
): number {
  const base = Math.max(0, Number(t.waiting_ms) || 0);
  if (t.status === 'waiting' && t.waiting_since && Number.isFinite(nowMs)) {
    const since = Date.parse(t.waiting_since);
    if (Number.isFinite(since)) return base + Math.max(0, nowMs - since);
  }
  return base;
}

/**
 * Compute first-response and resolution SLA state for a ticket relative to
 * `nowIso`. If the milestone has happened the breach is judged against the
 * actual time; otherwise against now (an open, overdue ticket is breached).
 * Resolution is considered met at resolved_at, or at closed_at for a ticket
 * closed without a separate resolve step.
 */
export function computeSla(t: SlaInput, nowIso: string, policy: SlaPolicy = DEFAULT_SLA_POLICY): SlaStatus {
  const { responseHours, resolutionHours } = slaTargets(t.priority, policy);
  const created = Date.parse(t.created_at);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(created)) {
    return {
      responseHours, resolutionHours,
      responseDueAt: null, resolutionDueAt: null,
      responded: t.first_response_at !== null, resolved: t.resolved_at !== null,
      responseBreached: false, resolutionBreached: false,
      responseRemainingMs: null, resolutionRemainingMs: null,
      pausedMs: 0,
    };
  }
  const paused = pausedResolutionMs(t, now);
  const responseDue = created + responseHours * 3_600_000;
  // The resolution window is extended by the time the ticket spent `waiting` on
  // the requester, so the clock is effectively paused across those spans.
  const resolutionDue = created + resolutionHours * 3_600_000 + paused;

  const respAt = t.first_response_at ? Date.parse(t.first_response_at) : null;
  const doneAt = t.resolved_at
    ? Date.parse(t.resolved_at)
    : t.status === 'closed' && t.closed_at
      ? Date.parse(t.closed_at)
      : null;

  const respMark = respAt ?? now;
  const doneMark = doneAt ?? now;

  return {
    responseHours,
    resolutionHours,
    responseDueAt: new Date(responseDue).toISOString(),
    resolutionDueAt: new Date(resolutionDue).toISOString(),
    responded: respAt !== null,
    resolved: doneAt !== null,
    responseBreached: respMark > responseDue,
    resolutionBreached: doneMark > resolutionDue,
    responseRemainingMs: responseDue - respMark,
    resolutionRemainingMs: resolutionDue - doneMark,
    pausedMs: paused,
  };
}
