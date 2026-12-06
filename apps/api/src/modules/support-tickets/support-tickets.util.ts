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

// ── Analytics (throughput + SLA performance) ───────────────────────────────────

/** Statuses in which a ticket is still being worked (not resolved/closed). */
export const OPEN_TICKET_STATUSES = ['open', 'in_progress', 'waiting'] as const;
/** Canonical display order for the status/priority breakdowns. */
const STATUS_ORDER = ['open', 'in_progress', 'waiting', 'resolved', 'closed'];
const PRIORITY_ORDER = ['urgent', 'high', 'medium', 'low'];

export interface TicketStatRow extends SlaInput {
  category: string;
}

export interface TicketAnalytics {
  total: number;
  open: number; // open + in_progress + waiting
  resolved: number; // status resolved
  closed: number;
  unanswered: number; // still open-ish with no first response yet
  byStatus: { status: string; count: number }[];
  byPriority: { priority: string; count: number }[];
  byCategory: { category: string; count: number }[];
  sla: {
    responseBreached: number;
    resolutionBreached: number;
    responseBreachRate: number | null; // breached / total, 1-dp percentage
    resolutionBreachRate: number | null;
  };
  avgFirstResponseHours: number | null; // mean over tickets that have a first response
  avgResolutionHours: number | null; // mean over tickets that reached resolved/closed
}

function isOpenStatus(status: string): boolean {
  return (OPEN_TICKET_STATUSES as readonly string[]).includes(status);
}

function hours1(ms: number): number {
  return Math.round((ms / 3_600_000) * 10) / 10;
}

function rate1(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 10;
}

function tally(order: string[], counts: Map<string, number>): { key: string; count: number }[] {
  const seen = [...counts.keys()];
  const ordered = [...order.filter((k) => counts.has(k)), ...seen.filter((k) => !order.includes(k)).sort()];
  return ordered.map((key) => ({ key, count: counts.get(key) ?? 0 }));
}

/**
 * Roll a set of tickets into a help-desk read model: the status/priority/
 * category breakdowns, the open backlog and unanswered count, SLA breach counts
 * and rates (judged by computeSla, so an open overdue ticket counts as
 * breached), and the mean first-response and resolution times. Pure and
 * decimal-safe; `now` and the policy are passed in so it unit-tests directly.
 */
export function summarizeTicketAnalytics(
  rows: TicketStatRow[],
  nowIso: string,
  policy: SlaPolicy = DEFAULT_SLA_POLICY,
): TicketAnalytics {
  let open = 0;
  let resolved = 0;
  let closed = 0;
  let unanswered = 0;
  let responseBreached = 0;
  let resolutionBreached = 0;
  let respSum = 0;
  let respN = 0;
  let resoSum = 0;
  let resoN = 0;
  const byStatus = new Map<string, number>();
  const byPriority = new Map<string, number>();
  const byCategory = new Map<string, number>();

  for (const r of rows) {
    byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
    byPriority.set(r.priority, (byPriority.get(r.priority) ?? 0) + 1);
    const category = (r.category && r.category.trim()) || 'other';
    byCategory.set(category, (byCategory.get(category) ?? 0) + 1);

    if (r.status === 'resolved') resolved += 1;
    else if (r.status === 'closed') closed += 1;
    else if (isOpenStatus(r.status)) open += 1;

    if (isOpenStatus(r.status) && r.first_response_at === null) unanswered += 1;

    const sla = computeSla(r, nowIso, policy);
    if (sla.responseBreached) responseBreached += 1;
    if (sla.resolutionBreached) resolutionBreached += 1;

    const created = Date.parse(r.created_at);
    if (r.first_response_at) {
      const t = Date.parse(r.first_response_at);
      if (Number.isFinite(created) && Number.isFinite(t) && t >= created) {
        respSum += t - created;
        respN += 1;
      }
    }
    const doneIso = r.resolved_at ?? (r.status === 'closed' ? r.closed_at : null);
    if (doneIso) {
      const t = Date.parse(doneIso);
      if (Number.isFinite(created) && Number.isFinite(t) && t >= created) {
        resoSum += t - created;
        resoN += 1;
      }
    }
  }

  const total = rows.length;
  return {
    total,
    open,
    resolved,
    closed,
    unanswered,
    byStatus: tally(STATUS_ORDER, byStatus).map((x) => ({ status: x.key, count: x.count })),
    byPriority: tally(PRIORITY_ORDER, byPriority).map((x) => ({ priority: x.key, count: x.count })),
    byCategory: [...byCategory.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    sla: {
      responseBreached,
      resolutionBreached,
      responseBreachRate: rate1(responseBreached, total),
      resolutionBreachRate: rate1(resolutionBreached, total),
    },
    avgFirstResponseHours: respN > 0 ? hours1(respSum / respN) : null,
    avgResolutionHours: resoN > 0 ? hours1(resoSum / resoN) : null,
  };
}

// ── SLA watchlist (the at-risk queue agents work from) ──────────────────────────

/** How urgent a pending SLA milestone is, worst first. */
export type WatchLevel = 'escalating' | 'breached' | 'due_soon';
/** Which SLA clock drives a watchlist entry. */
export type WatchMilestone = 'response' | 'resolution';

/** Default lead time (hours) before a due milestone counts as "due soon". */
export const DEFAULT_DUE_SOON_HOURS = 4;

const WATCH_RANK: Record<WatchLevel, number> = { escalating: 3, breached: 2, due_soon: 1 };

export interface WatchlistTicket extends SlaInput {
  id: string;
  number: string;
  subject: string;
  assignee_id: string | null;
}

export interface WatchlistItem {
  id: string;
  number: string;
  subject: string;
  priority: string;
  status: string;
  assigneeId: string | null;
  /** The worst level across the ticket's pending milestones. */
  level: WatchLevel;
  /** The milestone that set that level. */
  milestone: WatchMilestone;
  dueAt: string | null;
  /** Signed ms to due for the governing milestone (negative = overdue). */
  remainingMs: number;
  /** Ms overdue for the governing milestone (0 when still within target). */
  overdueMs: number;
}

export interface SlaWatchlist {
  items: WatchlistItem[];
  counts: { escalating: number; breached: number; dueSoon: number };
}

/**
 * Level of a single pending milestone given its (signed) remaining time and the
 * org's escalation grace. Overdue beyond the grace is `escalating`; any other
 * overdue is `breached`; within the due-soon window is `due_soon`; else null
 * (healthy, not on the list).
 */
function milestoneLevel(
  remainingMs: number | null,
  escalationHours: number | null,
  dueSoonMs: number,
): WatchLevel | null {
  if (remainingMs === null) return null;
  if (remainingMs <= 0) return escalationDue(remainingMs, escalationHours) ? 'escalating' : 'breached';
  if (remainingMs <= dueSoonMs) return 'due_soon';
  return null;
}

/**
 * Build the at-risk queue from a set of still-actionable tickets: for each, take
 * the worse of its pending first-response and resolution milestones (a milestone
 * already met is ignored), keep only those that are due-soon, breached or
 * escalating, and sort most-urgent-first (worst level, then most overdue, then
 * oldest). Pure — `now`, the policy, the escalation grace and the due-soon
 * window are all passed in, so it unit-tests directly.
 */
export function buildSlaWatchlist(
  rows: WatchlistTicket[],
  nowIso: string,
  policy: SlaPolicy = DEFAULT_SLA_POLICY,
  escalationHours: number | null = null,
  dueSoonHours: number = DEFAULT_DUE_SOON_HOURS,
): SlaWatchlist {
  const dueSoonMs = Math.max(0, dueSoonHours) * 3_600_000;
  const items: WatchlistItem[] = [];

  for (const r of rows) {
    if (!isOpenStatus(r.status)) continue; // resolved/closed are not actionable
    const sla = computeSla(r, nowIso, policy);

    const candidates: { milestone: WatchMilestone; level: WatchLevel; remainingMs: number; dueAt: string | null }[] = [];
    if (!sla.responded) {
      const level = milestoneLevel(sla.responseRemainingMs, escalationHours, dueSoonMs);
      if (level) candidates.push({ milestone: 'response', level, remainingMs: sla.responseRemainingMs!, dueAt: sla.responseDueAt });
    }
    if (!sla.resolved) {
      const level = milestoneLevel(sla.resolutionRemainingMs, escalationHours, dueSoonMs);
      if (level) candidates.push({ milestone: 'resolution', level, remainingMs: sla.resolutionRemainingMs!, dueAt: sla.resolutionDueAt });
    }
    if (candidates.length === 0) continue;

    // Governing milestone: worst level, then the one most overdue (least remaining).
    candidates.sort((a, b) => WATCH_RANK[b.level] - WATCH_RANK[a.level] || a.remainingMs - b.remainingMs);
    const worst = candidates[0];
    items.push({
      id: r.id,
      number: r.number,
      subject: r.subject,
      priority: r.priority,
      status: r.status,
      assigneeId: r.assignee_id,
      level: worst.level,
      milestone: worst.milestone,
      dueAt: worst.dueAt,
      remainingMs: worst.remainingMs,
      overdueMs: worst.remainingMs < 0 ? -worst.remainingMs : 0,
    });
  }

  items.sort(
    (a, b) =>
      WATCH_RANK[b.level] - WATCH_RANK[a.level] ||
      a.remainingMs - b.remainingMs ||
      a.number.localeCompare(b.number),
  );

  return {
    items,
    counts: {
      escalating: items.filter((i) => i.level === 'escalating').length,
      breached: items.filter((i) => i.level === 'breached').length,
      dueSoon: items.filter((i) => i.level === 'due_soon').length,
    },
  };
}
