import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  canTransition,
  computeEntitlements,
  type Entitlements,
  hasFeature,
  type Plan,
  type SubStatus,
  type Subscription,
  type Usage,
  transitionEvent,
} from './subscriptions.util';

interface PlanRow {
  code: string;
  name: string;
  max_seats: number | null;
  max_projects: number | null;
  storage_gb: number | null;
  features: string[];
  monthly_price_cents: number | null;
  is_active: boolean;
  sort_order: number;
}

interface SubRow {
  id: string;
  org_id: string;
  plan_code: string;
  status: SubStatus;
  seats: number;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
}

const mapPlan = (r: PlanRow): Plan => ({
  code: r.code,
  name: r.name,
  maxSeats: r.max_seats,
  maxProjects: r.max_projects,
  storageGb: r.storage_gb,
  features: r.features ?? [],
  monthlyPriceCents: r.monthly_price_cents,
  isActive: r.is_active,
  sortOrder: r.sort_order,
});

const mapSub = (r: SubRow): Subscription => ({
  id: r.id,
  orgId: r.org_id,
  planCode: r.plan_code,
  status: r.status,
  seats: r.seats,
  trialEndsAt: r.trial_ends_at,
  currentPeriodStart: r.current_period_start,
  currentPeriodEnd: r.current_period_end,
  canceledAt: r.canceled_at,
  suspendedAt: r.suspended_at,
  suspensionReason: r.suspension_reason,
});

export interface SubscriptionView {
  subscription: Subscription;
  plan: Plan;
  entitlements: Entitlements;
}

@Injectable()
export class SubscriptionsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: RequestContext): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /** The platform plan catalog (active plans, cheapest first). */
  async listPlans(ctx: RequestContext): Promise<Plan[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(`select * from plans where is_active = true order by sort_order, code`)
      ).rows as PlanRow[];
      return rows.map(mapPlan);
    });
  }

  /** Load the org's subscription joined to its plan, or null if none exists. */
  private async load(client: PoolClient, orgId: string): Promise<{ sub: Subscription; plan: Plan } | null> {
    const subRow = (
      await client.query(`select * from subscriptions where org_id = $1`, [orgId])
    ).rows[0] as SubRow | undefined;
    if (!subRow) return null;
    const planRow = (
      await client.query(`select * from plans where code = $1`, [subRow.plan_code])
    ).rows[0] as PlanRow | undefined;
    if (!planRow) return null;
    return { sub: mapSub(subRow), plan: mapPlan(planRow) };
  }

  /** Live usage counts — active seats (memberships) and active projects. */
  private async usage(client: PoolClient): Promise<Usage> {
    const seats = Number(
      (await client.query(`select count(*)::int as n from memberships where status = 'active'`)).rows[0].n,
    );
    const projects = Number(
      (
        await client.query(
          `select count(*)::int as n from projects where status = 'active' and deleted_at is null`,
        )
      ).rows[0].n,
    );
    return { seats, projects };
  }

  /** The org's current subscription, plan and computed entitlements. */
  async getSubscription(ctx: RequestContext): Promise<SubscriptionView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      const usage = await this.usage(client);
      const entitlements = computeEntitlements(loaded.plan, loaded.sub, usage, new Date().toISOString());
      return { subscription: loaded.sub, plan: loaded.plan, entitlements };
    });
  }

  private async recordEvent(
    client: PoolClient,
    subId: string,
    event: string,
    fromStatus: SubStatus | null,
    toStatus: SubStatus | null,
    detail: Record<string, unknown>,
    actorId: string,
  ): Promise<void> {
    await client.query(
      `insert into subscription_events (org_id, subscription_id, event, from_status, to_status, detail, actor_id)
         values (current_org_id(), $1, $2, $3, $4, $5, $6)`,
      [subId, event, fromStatus, toStatus, JSON.stringify(detail), actorId],
    );
  }

  /** Move the org to a different plan; clamps purchased seats to the new max. */
  async changePlan(ctx: RequestContext, planCode: string): Promise<SubscriptionView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      const planRow = (
        await client.query(`select * from plans where code = $1 and is_active = true`, [planCode])
      ).rows[0] as PlanRow | undefined;
      if (!planRow) throw new BadRequestException(`Unknown or inactive plan: ${planCode}`);
      const plan = mapPlan(planRow);
      if (plan.code === loaded.sub.planCode) {
        // No-op change — return current view rather than writing a spurious event.
        const usage = await this.usage(client);
        return {
          subscription: loaded.sub,
          plan,
          entitlements: computeEntitlements(plan, loaded.sub, usage, new Date().toISOString()),
        };
      }
      // Clamp seats into the new plan's ceiling (if any).
      const seats = plan.maxSeats === null ? loaded.sub.seats : Math.min(loaded.sub.seats, plan.maxSeats);
      const updated = (
        await client.query(
          `update subscriptions set plan_code = $1, seats = $2 where org_id = $3 returning *`,
          [plan.code, seats, orgId],
        )
      ).rows[0] as SubRow;
      await this.recordEvent(
        client,
        loaded.sub.id,
        'plan_changed',
        loaded.sub.status,
        loaded.sub.status,
        { from: loaded.sub.planCode, to: plan.code, seats },
        ctx.userId,
      );
      const sub = mapSub(updated);
      const usage = await this.usage(client);
      return { subscription: sub, plan, entitlements: computeEntitlements(plan, sub, usage, new Date().toISOString()) };
    });
  }

  /** Adjust the purchased seat count (within the plan max, not below active seats). */
  async setSeats(ctx: RequestContext, seats: number): Promise<SubscriptionView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      if (loaded.plan.maxSeats !== null && seats > loaded.plan.maxSeats) {
        throw new BadRequestException(
          `The ${loaded.plan.name} plan allows at most ${loaded.plan.maxSeats} seats`,
        );
      }
      const usage = await this.usage(client);
      if (seats < usage.seats) {
        throw new BadRequestException(
          `Cannot set ${seats} seats: ${usage.seats} are already in use. Remove members first.`,
        );
      }
      const updated = (
        await client.query(`update subscriptions set seats = $1 where org_id = $2 returning *`, [seats, orgId])
      ).rows[0] as SubRow;
      await this.recordEvent(
        client,
        loaded.sub.id,
        'seats_changed',
        loaded.sub.status,
        loaded.sub.status,
        { from: loaded.sub.seats, to: seats },
        ctx.userId,
      );
      const sub = mapSub(updated);
      return {
        subscription: sub,
        plan: loaded.plan,
        entitlements: computeEntitlements(loaded.plan, sub, usage, new Date().toISOString()),
      };
    });
  }

  /** Apply a lifecycle status change (suspend / resume / cancel), audited. */
  private async transition(
    ctx: RequestContext,
    to: SubStatus,
    patch: { suspensionReason?: string | null } = {},
  ): Promise<SubscriptionView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      const from = loaded.sub.status;
      if (!canTransition(from, to)) {
        throw new BadRequestException(`Cannot move a ${from} subscription to ${to}`);
      }
      const suspendedAt = to === 'suspended' ? 'now()' : from === 'suspended' ? 'null' : 'suspended_at';
      const canceledAt = to === 'canceled' ? 'now()' : to === 'active' ? 'null' : 'canceled_at';
      const updated = (
        await client.query(
          `update subscriptions
              set status = $1,
                  suspension_reason = $2,
                  suspended_at = ${suspendedAt},
                  canceled_at = ${canceledAt}
            where org_id = $3 returning *`,
          [to, to === 'suspended' ? (patch.suspensionReason ?? null) : null, orgId],
        )
      ).rows[0] as SubRow;
      await this.recordEvent(
        client,
        loaded.sub.id,
        transitionEvent(from, to),
        from,
        to,
        patch.suspensionReason ? { reason: patch.suspensionReason } : {},
        ctx.userId,
      );
      const sub = mapSub(updated);
      const usage = await this.usage(client);
      return {
        subscription: sub,
        plan: loaded.plan,
        entitlements: computeEntitlements(loaded.plan, sub, usage, new Date().toISOString()),
      };
    });
  }

  suspend(ctx: RequestContext, reason?: string): Promise<SubscriptionView> {
    return this.transition(ctx, 'suspended', { suspensionReason: reason ?? null });
  }

  resume(ctx: RequestContext): Promise<SubscriptionView> {
    return this.transition(ctx, 'active');
  }

  cancel(ctx: RequestContext): Promise<SubscriptionView> {
    return this.transition(ctx, 'canceled');
  }

  /** The lifecycle audit trail, most recent first. */
  async events(ctx: RequestContext): Promise<unknown[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      return (
        await client.query(
          `select event, from_status, to_status, detail, actor_id, created_at
             from subscription_events where org_id = $1 order by created_at desc limit 100`,
          [orgId],
        )
      ).rows;
    });
  }

  // ── Enforcement used by other modules / the FeatureGuard ──────────────────

  /**
   * Resolve the org's entitlements on an already-open tenant client (so callers
   * can enforce inside their own transaction). Returns null when the org has no
   * subscription at all — callers treat that as "unconstrained" so the platform
   * never hard-locks an org that was provisioned before billing existed.
   */
  async entitlementsOn(client: PoolClient, orgId: string): Promise<Entitlements | null> {
    const loaded = await this.load(client, orgId);
    if (!loaded) return null;
    const usage = await this.usage(client);
    return computeEntitlements(loaded.plan, loaded.sub, usage, new Date().toISOString());
  }

  /** Throw 402 unless the org may create another project under its plan. */
  async assertCanCreateProject(client: PoolClient, orgId: string): Promise<void> {
    const ent = await this.entitlementsOn(client, orgId);
    if (!ent) return; // no subscription → unconstrained
    if (!ent.active) {
      throw new HttpException(
        'This organization’s subscription is not active. Renew to create projects.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    if (ent.atLimit.projects) {
      throw new HttpException(
        `Project limit reached for this plan (${ent.limits.projects}). Upgrade to add more.`,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
  }

  /** Whether a feature is unlocked for the org right now (for the FeatureGuard). */
  async isFeatureEnabled(ctx: RequestContext, key: string): Promise<boolean> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const ent = await this.entitlementsOn(client, orgId);
      if (!ent) return true; // unconstrained org
      return hasFeature(ent, key);
    });
  }
}
