import { describe, expect, it } from 'vitest';
import {
  canAddProject,
  canAddSeat,
  canTransition,
  computeEntitlements,
  hasFeature,
  inTrial,
  invoiceAmountCents,
  isActive,
  type Plan,
  storageExceeded,
  storageLimitBytes,
  type Subscription,
  transitionEvent,
} from '../subscriptions.util';

const GB = 1024 * 1024 * 1024;

const NOW = '2026-06-15T12:00:00.000Z';

const plan = (over: Partial<Plan> = {}): Plan => ({
  code: 'pro',
  name: 'Pro',
  maxSeats: 50,
  maxProjects: 25,
  storageGb: 100,
  features: ['analytics', 'api_access', 'webhooks'],
  monthlyPriceCents: 1990000,
  isActive: true,
  sortOrder: 30,
  ...over,
});

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 's1',
  orgId: 'o1',
  planCode: 'pro',
  status: 'active',
  seats: 10,
  trialEndsAt: null,
  currentPeriodStart: NOW,
  currentPeriodEnd: null,
  canceledAt: null,
  suspendedAt: null,
  suspensionReason: null,
  ...over,
});

describe('subscription activity', () => {
  it('active status grants service', () => {
    expect(isActive(sub({ status: 'active' }), NOW)).toBe(true);
  });

  it('open-ended trial grants service; expired trial does not', () => {
    expect(inTrial(sub({ status: 'trialing', trialEndsAt: null }), NOW)).toBe(true);
    expect(inTrial(sub({ status: 'trialing', trialEndsAt: '2026-06-20T00:00:00Z' }), NOW)).toBe(true);
    expect(inTrial(sub({ status: 'trialing', trialEndsAt: '2026-06-10T00:00:00Z' }), NOW)).toBe(false);
    expect(isActive(sub({ status: 'trialing', trialEndsAt: '2026-06-10T00:00:00Z' }), NOW)).toBe(false);
  });

  it('past_due, suspended and canceled do not grant service', () => {
    for (const status of ['past_due', 'suspended', 'canceled'] as const) {
      expect(isActive(sub({ status }), NOW)).toBe(false);
    }
  });
});

describe('computeEntitlements', () => {
  it('seat limit is the purchased seats under a finite plan; unlimited when the plan is', () => {
    const paid = computeEntitlements(plan({ maxSeats: 50 }), sub({ seats: 10 }), { seats: 4, projects: 2 }, NOW);
    expect(paid.limits.seats).toBe(10);
    expect(paid.remaining.seats).toBe(6);
    expect(paid.atLimit.seats).toBe(false);

    const unlimited = computeEntitlements(plan({ maxSeats: null }), sub({ seats: 10 }), { seats: 999, projects: 0 }, NOW);
    expect(unlimited.limits.seats).toBeNull();
    expect(unlimited.remaining.seats).toBeNull();
    expect(unlimited.atLimit.seats).toBe(false);
  });

  it('flags at-limit and clamps remaining at zero (never negative)', () => {
    const ent = computeEntitlements(plan({ maxProjects: 5 }), sub(), { seats: 1, projects: 7 }, NOW);
    expect(ent.limits.projects).toBe(5);
    expect(ent.remaining.projects).toBe(0);
    expect(ent.atLimit.projects).toBe(true);
    expect(canAddProject(ent)).toBe(false);
  });

  it('exposes features only while service is active', () => {
    const active = computeEntitlements(plan(), sub({ status: 'active' }), { seats: 1, projects: 1 }, NOW);
    expect(active.features).toContain('api_access');
    expect(hasFeature(active, 'api_access')).toBe(true);
    expect(hasFeature(active, 'sso')).toBe(false);

    const suspended = computeEntitlements(plan(), sub({ status: 'suspended' }), { seats: 1, projects: 1 }, NOW);
    expect(suspended.features).toEqual([]);
    expect(hasFeature(suspended, 'api_access')).toBe(false);
  });

  it('canAddSeat / canAddProject require both active service and headroom', () => {
    const full = computeEntitlements(plan({ maxSeats: 3, maxProjects: 1 }), sub({ seats: 3 }), { seats: 3, projects: 1 }, NOW);
    expect(canAddSeat(full)).toBe(false);
    expect(canAddProject(full)).toBe(false);

    const room = computeEntitlements(plan({ maxSeats: 3, maxProjects: 5 }), sub({ seats: 3 }), { seats: 1, projects: 1 }, NOW);
    expect(canAddSeat(room)).toBe(true);
    expect(canAddProject(room)).toBe(true);

    const inactive = computeEntitlements(plan({ maxSeats: null, maxProjects: null }), sub({ status: 'canceled' }), { seats: 0, projects: 0 }, NOW);
    expect(canAddSeat(inactive)).toBe(false); // unlimited but not active
    expect(canAddProject(inactive)).toBe(false);
  });
});

describe('invoiceAmountCents', () => {
  it('bills the plan monthly fee; zero for Free', () => {
    expect(invoiceAmountCents(plan({ monthlyPriceCents: 1990000 }))).toEqual({ amountCents: 1990000, custom: false });
    expect(invoiceAmountCents(plan({ monthlyPriceCents: 0 }))).toEqual({ amountCents: 0, custom: false });
  });

  it('marks a NULL-priced plan as custom (no auto-invoice)', () => {
    expect(invoiceAmountCents(plan({ monthlyPriceCents: null }))).toEqual({ amountCents: 0, custom: true });
  });

  it('never bills a negative amount', () => {
    expect(invoiceAmountCents(plan({ monthlyPriceCents: -500 })).amountCents).toBe(0);
  });
});

describe('lifecycle state machine', () => {
  it('permits the documented transitions and rejects the rest', () => {
    expect(canTransition('trialing', 'active')).toBe(true);
    expect(canTransition('active', 'suspended')).toBe(true);
    expect(canTransition('suspended', 'active')).toBe(true);
    expect(canTransition('past_due', 'active')).toBe(true);
    expect(canTransition('canceled', 'active')).toBe(true); // resubscribe
    expect(canTransition('active', 'active')).toBe(true); // identity

    expect(canTransition('canceled', 'suspended')).toBe(false);
    expect(canTransition('suspended', 'past_due')).toBe(false);
    expect(canTransition('trialing', 'trialing' as never)).toBe(true);
  });

  it('names the audit event for each transition', () => {
    expect(transitionEvent('active', 'suspended')).toBe('suspended');
    expect(transitionEvent('suspended', 'active')).toBe('resumed');
    expect(transitionEvent('past_due', 'active')).toBe('resumed');
    expect(transitionEvent('trialing', 'active')).toBe('activated');
    expect(transitionEvent('active', 'canceled')).toBe('canceled');
    expect(transitionEvent('active', 'past_due')).toBe('past_due');
  });

  it('computes storage limits and whether a write would exceed them', () => {
    expect(storageLimitBytes(null)).toBeNull(); // unlimited
    expect(storageLimitBytes(1)).toBe(GB);
    expect(storageLimitBytes(10)).toBe(10 * GB);

    // Unlimited plan never exceeds.
    expect(storageExceeded(null, 999 * GB, GB)).toBe(false);
    // Under the 1 GB limit with room → ok.
    expect(storageExceeded(1, 500 * 1024 * 1024, 100 * 1024 * 1024)).toBe(false);
    // Exactly at the limit → ok (not over).
    expect(storageExceeded(1, GB, 0)).toBe(false);
    // One byte over → exceeds.
    expect(storageExceeded(1, GB, 1)).toBe(true);
    // A negative/zero addition cannot exceed on its own.
    expect(storageExceeded(1, GB, -5)).toBe(false);
  });
});
