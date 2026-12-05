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

/**
 * First-response and resolution SLA windows per priority, in calendar hours.
 * An unknown priority falls back to 'medium'. These are code-defined policy,
 * not configurable per org (see the honest gap in the module doc).
 */
const SLA_POLICY: Record<string, SlaTargets> = {
  urgent: { responseHours: 1, resolutionHours: 8 },
  high: { responseHours: 4, resolutionHours: 24 },
  medium: { responseHours: 8, resolutionHours: 72 },
  low: { responseHours: 24, resolutionHours: 168 },
};

export function slaTargets(priority: string): SlaTargets {
  return SLA_POLICY[priority] ?? SLA_POLICY.medium;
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
}

export interface SlaInput {
  priority: string;
  created_at: string;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  status: string;
}

/**
 * Compute first-response and resolution SLA state for a ticket relative to
 * `nowIso`. If the milestone has happened the breach is judged against the
 * actual time; otherwise against now (an open, overdue ticket is breached).
 * Resolution is considered met at resolved_at, or at closed_at for a ticket
 * closed without a separate resolve step.
 */
export function computeSla(t: SlaInput, nowIso: string): SlaStatus {
  const { responseHours, resolutionHours } = slaTargets(t.priority);
  const created = Date.parse(t.created_at);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(created)) {
    return {
      responseHours, resolutionHours,
      responseDueAt: null, resolutionDueAt: null,
      responded: t.first_response_at !== null, resolved: t.resolved_at !== null,
      responseBreached: false, resolutionBreached: false,
      responseRemainingMs: null, resolutionRemainingMs: null,
    };
  }
  const responseDue = created + responseHours * 3_600_000;
  const resolutionDue = created + resolutionHours * 3_600_000;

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
  };
}
