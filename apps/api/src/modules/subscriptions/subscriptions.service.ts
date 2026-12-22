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
  invoiceAmountCents,
  isActive,
  type Plan,
  storageExceeded,
  storageLimitBytes,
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
  /** Live storage consumption vs the plan limit (bytes); limit null = unlimited. */
  storage?: { usedBytes: number; limitBytes: number | null };
}

export interface Invoice {
  id: string;
  number: string;
  planCode: string;
  seats: number;
  periodStart: string;
  periodEnd: string;
  amountCents: number;
  currency: string;
  status: 'open' | 'paid' | 'void';
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
}

interface InvoiceRow {
  id: string;
  number: string;
  plan_code: string;
  seats: number;
  period_start: string;
  period_end: string;
  amount_cents: number;
  currency: string;
  status: 'open' | 'paid' | 'void';
  issued_at: string;
  due_at: string | null;
  paid_at: string | null;
}

const mapInvoice = (r: InvoiceRow): Invoice => ({
  id: r.id,
  number: r.number,
  planCode: r.plan_code,
  seats: r.seats,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  amountCents: r.amount_cents,
  currency: r.currency,
  status: r.status,
  issuedAt: r.issued_at,
  dueAt: r.due_at,
  paidAt: r.paid_at,
});

export interface RenewalResult {
  subscription: SubscriptionView;
  invoice: Invoice | null; // null for a custom-priced (Enterprise) plan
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
      const usedBytes = await this.storageUsageBytes(client);
      return {
        subscription: loaded.sub,
        plan: loaded.plan,
        entitlements,
        storage: { usedBytes, limitBytes: storageLimitBytes(loaded.plan.storageGb) },
      };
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

  /** Convert a trial (or a past_due/suspended subscription) to active. */
  activate(ctx: RequestContext): Promise<SubscriptionView> {
    return this.transition(ctx, 'active');
  }

  /**
   * Start a free trial on a plan: the subscription moves to `trialing` with a
   * trial window (default 14 days), clearing any prior suspension/cancellation.
   * Entitlements treat an in-window trial as active, so the org gets the plan's
   * features immediately; it converts with activate() or lapses when the window
   * passes.
   */
  async startTrial(ctx: RequestContext, planCode: string, days = 14): Promise<SubscriptionView> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      const planRow = (
        await client.query(`select * from plans where code = $1 and is_active = true`, [planCode])
      ).rows[0] as PlanRow | undefined;
      if (!planRow) throw new BadRequestException(`Unknown or inactive plan: ${planCode}`);
      const plan = mapPlan(planRow);
      const seats = plan.maxSeats === null ? loaded.sub.seats : Math.min(loaded.sub.seats, plan.maxSeats);
      const updated = (
        await client.query(
          `update subscriptions
              set plan_code = $1,
                  status = 'trialing',
                  seats = $2,
                  trial_ends_at = now() + make_interval(days => $3),
                  current_period_start = now(),
                  current_period_end = now() + make_interval(days => $3),
                  canceled_at = null,
                  suspended_at = null,
                  suspension_reason = null
            where org_id = $4
          returning *`,
          [plan.code, seats, days, orgId],
        )
      ).rows[0] as SubRow;
      await this.recordEvent(
        client,
        loaded.sub.id,
        'trial_started',
        loaded.sub.status,
        'trialing',
        { plan: plan.code, days },
        ctx.userId,
      );
      const sub = mapSub(updated);
      const usage = await this.usage(client);
      return { subscription: sub, plan, entitlements: computeEntitlements(plan, sub, usage, new Date().toISOString()) };
    });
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

  // ── Billing: renewal & invoices ───────────────────────────────────────────

  private async nextInvoiceNumber(client: PoolClient, orgId: string): Promise<string> {
    const n = Number(
      (await client.query(`select count(*)::int as n from subscription_invoices where org_id = $1`, [orgId]))
        .rows[0].n,
    );
    return `INV-${String(n + 1).padStart(5, '0')}`;
  }

  /**
   * Advance the subscription's billing period by one month and, unless the plan
   * is custom-priced, issue an invoice for the period. A zero-fee plan issues a
   * £0 invoice marked paid immediately; a priced plan issues an `open` invoice
   * due in 7 days. Renewing a past_due subscription brings it back to active.
   */
  async renew(ctx: RequestContext): Promise<RenewalResult> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const loaded = await this.load(client, orgId);
      if (!loaded) throw new NotFoundException('This organization has no subscription');
      if (loaded.sub.status === 'canceled') {
        throw new BadRequestException('Cannot renew a canceled subscription — resubscribe first');
      }
      // New period starts at the old period end (or now if none), runs one month.
      const updated = (
        await client.query(
          `update subscriptions
              set status = case when status = 'past_due' then 'active' else status end,
                  current_period_start = coalesce(current_period_end, now()),
                  current_period_end = coalesce(current_period_end, now()) + interval '1 month'
            where org_id = $1
          returning *`,
          [orgId],
        )
      ).rows[0] as SubRow;
      const sub = mapSub(updated);

      const { amountCents, custom } = invoiceAmountCents(loaded.plan);
      let invoice: Invoice | null = null;
      if (!custom) {
        const number = await this.nextInvoiceNumber(client, orgId);
        const paidNow = amountCents === 0;
        const row = (
          await client.query(
            `insert into subscription_invoices
               (org_id, subscription_id, number, plan_code, seats, period_start, period_end,
                amount_cents, currency, status, due_at, paid_at)
             values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, 'INR', $8, $5::timestamptz + interval '7 days', $9)
             returning *`,
            [
              sub.id,
              number,
              loaded.plan.code,
              sub.seats,
              sub.currentPeriodStart,
              sub.currentPeriodEnd,
              amountCents,
              paidNow ? 'paid' : 'open',
              paidNow ? new Date().toISOString() : null,
            ],
          )
        ).rows[0] as InvoiceRow;
        invoice = mapInvoice(row);
      }

      await this.recordEvent(
        client,
        sub.id,
        'renewed',
        loaded.sub.status,
        sub.status,
        {
          periodStart: sub.currentPeriodStart,
          periodEnd: sub.currentPeriodEnd,
          amountCents,
          invoiceNumber: invoice?.number ?? null,
        },
        ctx.userId,
      );

      const usage = await this.usage(client);
      return {
        subscription: {
          subscription: sub,
          plan: loaded.plan,
          entitlements: computeEntitlements(loaded.plan, sub, usage, new Date().toISOString()),
        },
        invoice,
      };
    });
  }

  /**
   * Renew the subscription only if its billing period has ended — the behavior
   * the `subscription_billing` scheduled job wants. A canceled subscription, or
   * one whose period has not yet closed, is a no-op. Keeps the tenant intact, so
   * it runs safely inside the per-org scheduled-jobs runner. Accepts the runner's
   * minimal context shape.
   */
  async autoRenew(
    ctx: { orgId: string | null; userId: string },
  ): Promise<{ renewed: boolean; invoiceNumber?: string | null; reason?: string }> {
    const orgId = this.requireOrg(ctx as RequestContext);
    const due = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(`select status, current_period_end from subscriptions where org_id = $1`, [orgId])
      ).rows[0] as { status: SubStatus; current_period_end: string | null } | undefined;
      if (!row) return { ok: false as const, reason: 'no subscription' };
      if (row.status === 'canceled') return { ok: false as const, reason: 'canceled' };
      if (!row.current_period_end) return { ok: false as const, reason: 'no billing period' };
      if (Date.parse(row.current_period_end) > Date.now()) {
        return { ok: false as const, reason: 'not yet due' };
      }
      return { ok: true as const };
    });
    if (!due.ok) return { renewed: false, reason: due.reason };
    const result = await this.renew({ orgId, userId: ctx.userId, token: '' });
    return { renewed: true, invoiceNumber: result.invoice?.number ?? null };
  }

  /** Subscription invoices, most recent first. */
  async listInvoices(ctx: RequestContext): Promise<Invoice[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `select * from subscription_invoices where org_id = $1 order by issued_at desc limit 200`,
          [orgId],
        )
      ).rows as InvoiceRow[];
      return rows.map(mapInvoice);
    });
  }

  /** Record an open invoice as paid (idempotent on an already-paid invoice). */
  async markInvoicePaid(ctx: RequestContext, invoiceId: string): Promise<Invoice> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = (
        await client.query(`select * from subscription_invoices where id = $1`, [invoiceId])
      ).rows[0] as InvoiceRow | undefined;
      if (!existing) throw new NotFoundException('Invoice not found');
      if (existing.status === 'void') throw new BadRequestException('Cannot pay a voided invoice');
      if (existing.status === 'paid') return mapInvoice(existing);
      const row = (
        await client.query(
          `update subscription_invoices set status = 'paid', paid_at = now() where id = $1 returning *`,
          [invoiceId],
        )
      ).rows[0] as InvoiceRow;
      return mapInvoice(row);
    });
  }

  /** Void an unpaid invoice (a paid one cannot be voided). */
  async voidInvoice(ctx: RequestContext, invoiceId: string): Promise<Invoice> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = (
        await client.query(`select * from subscription_invoices where id = $1`, [invoiceId])
      ).rows[0] as InvoiceRow | undefined;
      if (!existing) throw new NotFoundException('Invoice not found');
      if (existing.status === 'paid') throw new BadRequestException('Cannot void a paid invoice');
      const row = (
        await client.query(
          `update subscription_invoices set status = 'void' where id = $1 returning *`,
          [invoiceId],
        )
      ).rows[0] as InvoiceRow;
      return mapInvoice(row);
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

  /**
   * Current storage consumption for the org, in bytes: the committed size of
   * uploaded/verified objects plus the reserved size of in-flight reservations,
   * so a burst of reservations cannot overshoot the plan. Rejected/quarantined
   * objects do not count. RLS scopes the sum to the tenant.
   */
  async storageUsageBytes(client: PoolClient): Promise<number> {
    const row = (
      await client.query(
        `select (coalesce(sum(coalesce(size_bytes, reserved_size_bytes, 0)), 0)
                 + chat_storage_bytes())::bigint as used
           from media_assets
          where status in ('reserved', 'uploaded', 'verified')`,
      )
    ).rows[0] as { used: string };
    return Number(row.used);
  }

  /**
   * Throw 402 unless the org may store `addBytes` more under its plan. No
   * subscription → unconstrained; a non-active subscription is refused; an
   * unlimited plan always passes. Enforced at upload reservation.
   */
  async assertCanStore(client: PoolClient, orgId: string, addBytes: number): Promise<void> {
    const loaded = await this.load(client, orgId);
    if (!loaded) return; // no subscription → unconstrained
    if (!isActive(loaded.sub, new Date().toISOString())) {
      throw new HttpException(
        'This organization’s subscription is not active. Renew to upload files.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    if (loaded.plan.storageGb === null) return; // unlimited
    const used = await this.storageUsageBytes(client);
    if (storageExceeded(loaded.plan.storageGb, used, addBytes)) {
      const limit = storageLimitBytes(loaded.plan.storageGb)!;
      throw new HttpException(
        `Storage limit reached for this plan (${loaded.plan.storageGb} GB). ` +
          `Using ${(used / 1024 / 1024).toFixed(0)} MB of ${(limit / 1024 / 1024).toFixed(0)} MB. Upgrade for more.`,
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
