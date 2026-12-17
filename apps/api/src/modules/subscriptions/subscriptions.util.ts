/**
 * Pure helpers for the commercial SaaS layer (phase 8): the plan → entitlements
 * projection, the subscription lifecycle state machine, and the seat/project
 * limit checks. No NestJS / DB here, so the policy unit-tests directly and lives
 * in exactly one place.
 *
 * A NULL limit always means "unlimited". A subscription grants service while it
 * is `active`, or `trialing` within the trial window; `past_due`, `suspended`
 * and `canceled` do not.
 */

export type SubStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'canceled';

export interface Plan {
  code: string;
  name: string;
  maxSeats: number | null;
  maxProjects: number | null;
  storageGb: number | null;
  features: string[];
  monthlyPriceCents: number | null;
  isActive: boolean;
  sortOrder: number;
}

export interface Subscription {
  id: string;
  orgId: string;
  planCode: string;
  status: SubStatus;
  seats: number;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
}

export interface Usage {
  seats: number; // active memberships
  projects: number; // active, non-deleted projects
}

export interface Entitlements {
  status: SubStatus;
  /** True when the subscription currently grants service (active, or in trial). */
  active: boolean;
  /** Feature flags the plan unlocks — empty while service is not active. */
  features: string[];
  limits: { seats: number | null; projects: number | null; storageGb: number | null };
  usage: Usage;
  /** How many more of each the org may add; null = unlimited. */
  remaining: { seats: number | null; projects: number | null };
  /** True when usage has met or passed the limit (no headroom left). */
  atLimit: { seats: boolean; projects: boolean };
}

/** Whether a trialing subscription is still inside its trial window. */
export function inTrial(sub: Pick<Subscription, 'status' | 'trialEndsAt'>, nowIso: string): boolean {
  if (sub.status !== 'trialing') return false;
  if (!sub.trialEndsAt) return true; // open-ended trial
  return Date.parse(sub.trialEndsAt) > Date.parse(nowIso);
}

/** Whether the subscription currently grants service. */
export function isActive(sub: Pick<Subscription, 'status' | 'trialEndsAt'>, nowIso: string): boolean {
  return sub.status === 'active' || inTrial(sub, nowIso);
}

/**
 * The effective seat limit: unlimited (null) when the plan is unlimited,
 * otherwise the purchased seat count (which is itself capped at the plan max
 * when seats are set). A non-active subscription still reports the plan's shape;
 * `active` on the entitlements says whether service is granted.
 */
function seatLimit(plan: Plan, sub: Subscription): number | null {
  if (plan.maxSeats === null) return null;
  return Math.min(sub.seats, plan.maxSeats);
}

/** Project entitlements from the plan + live usage counts. */
export function computeEntitlements(plan: Plan, sub: Subscription, usage: Usage, nowIso: string): Entitlements {
  const active = isActive(sub, nowIso);
  const seats = seatLimit(plan, sub);
  const projects = plan.maxProjects;
  const remainingSeats = seats === null ? null : Math.max(0, seats - usage.seats);
  const remainingProjects = projects === null ? null : Math.max(0, projects - usage.projects);
  return {
    status: sub.status,
    active,
    features: active ? [...plan.features] : [],
    limits: { seats, projects, storageGb: plan.storageGb },
    usage,
    remaining: { seats: remainingSeats, projects: remainingProjects },
    atLimit: {
      seats: seats !== null && usage.seats >= seats,
      projects: projects !== null && usage.projects >= projects,
    },
  };
}

/** Whether a given feature is unlocked right now (active subscription + in plan). */
export function hasFeature(ent: Entitlements, key: string): boolean {
  return ent.active && ent.features.includes(key);
}

/** Room for one more project (service active and under the project limit). */
export function canAddProject(ent: Entitlements): boolean {
  return ent.active && !ent.atLimit.projects;
}

/** Room for one more seat (service active and under the seat limit). */
export function canAddSeat(ent: Entitlements): boolean {
  return ent.active && !ent.atLimit.seats;
}

// ── Billing (invoice amount for a period) ────────────────────────────────────

export interface InvoiceAmount {
  /** The amount due in minor units (paise). */
  amountCents: number;
  /** True when the plan is custom-priced (NULL fee) → billed off-platform, no auto-invoice. */
  custom: boolean;
}

/**
 * The amount an invoice should carry for one billing period of `plan`. The
 * seeded plans price a flat monthly tier fee (not per-seat), so the amount is
 * simply the plan's monthly fee; `seats` is recorded on the invoice for the
 * audit but does not scale a flat tier. A NULL plan fee marks a custom-priced
 * plan (Enterprise): no auto-invoice is issued (`custom: true`). A zero fee
 * (Free) yields a £0 invoice.
 */
export function invoiceAmountCents(plan: Plan): InvoiceAmount {
  if (plan.monthlyPriceCents === null) return { amountCents: 0, custom: true };
  return { amountCents: Math.max(0, plan.monthlyPriceCents), custom: false };
}

// ── Storage metering ─────────────────────────────────────────────────────────

/** Bytes in one gigabyte (binary). */
export const BYTES_PER_GB = 1024 * 1024 * 1024;

/** A plan's storage limit in bytes, or null when the plan is unlimited. */
export function storageLimitBytes(storageGb: number | null): number | null {
  return storageGb === null ? null : storageGb * BYTES_PER_GB;
}

/**
 * Whether storing `addBytes` more would push an org past its plan's storage
 * limit. Unlimited plans (null) never exceed; a non-positive addition never
 * exceeds on its own.
 */
export function storageExceeded(storageGb: number | null, usedBytes: number, addBytes: number): boolean {
  const limit = storageLimitBytes(storageGb);
  if (limit === null) return false;
  return usedBytes + Math.max(0, addBytes) > limit;
}

// ── Lifecycle state machine ──────────────────────────────────────────────────

const TRANSITIONS: Record<SubStatus, SubStatus[]> = {
  trialing: ['active', 'past_due', 'suspended', 'canceled'],
  active: ['past_due', 'suspended', 'canceled'],
  past_due: ['active', 'suspended', 'canceled'],
  suspended: ['active', 'canceled'],
  canceled: ['active'], // resubscribe reactivates
};

/** Whether `to` is a legal next status from `from`. Identity is always legal. */
export function canTransition(from: SubStatus, to: SubStatus): boolean {
  if (from === to) return true;
  return (TRANSITIONS[from] ?? []).includes(to);
}

/** The lifecycle event that corresponds to a transition, for the audit trail. */
export function transitionEvent(from: SubStatus, to: SubStatus): string {
  if (to === 'active' && (from === 'suspended' || from === 'past_due')) return 'resumed';
  switch (to) {
    case 'active':
      return 'activated';
    case 'suspended':
      return 'suspended';
    case 'canceled':
      return 'canceled';
    case 'past_due':
      return 'past_due';
    case 'trialing':
      return 'trial_started';
    default:
      return 'plan_changed';
  }
}
