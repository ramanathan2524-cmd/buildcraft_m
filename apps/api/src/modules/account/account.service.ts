import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import type { RequestContext } from '../../common/tenant/tenant-context';

/** Days an org can reopen a closed account before it is eligible for purge. */
const GRACE_DAYS = 30;

export interface ClosureStatus {
  status: 'active' | 'pending' | 'canceled' | 'purged';
  requestedAt?: string;
  scheduledPurgeAt?: string;
  reason?: string | null;
}

export interface PurgeResult {
  orgId: string;
  purged: boolean;
  orgName: string | null;
  rowCounts: Record<string, number>;
}

@Injectable()
export class AccountService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: RequestContext): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async count(client: PoolClient, table: string): Promise<number> {
    // `table` is a fixed literal from the curated list below, never user input.
    return Number((await client.query(`select count(*)::int as n from ${table}`)).rows[0].n);
  }

  /**
   * A portable JSON snapshot of the org's account: profile, subscription + plan,
   * invoices, members, projects, and per-domain row counts. RLS scopes every
   * query to the tenant, so this only ever exports the caller's own org.
   */
  async exportData(ctx: RequestContext): Promise<Record<string, unknown>> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const org = (
        await client.query(`select id, name, slug, created_at from organizations where id = $1`, [orgId])
      ).rows[0] ?? null;
      const subscription = (
        await client.query(
          `select s.plan_code, s.status, s.seats, s.trial_ends_at, s.current_period_start,
                  s.current_period_end, p.name as plan_name, p.features
             from subscriptions s join plans p on p.code = s.plan_code
            where s.org_id = $1`,
          [orgId],
        )
      ).rows[0] ?? null;
      const invoices = (
        await client.query(
          `select number, plan_code, amount_cents, currency, status, period_start, period_end, issued_at, paid_at
             from subscription_invoices where org_id = $1 order by issued_at`,
          [orgId],
        )
      ).rows;
      const members = (
        await client.query(
          `select u.display_name, u.email, m.primary_role, m.status
             from memberships m join app_users u on u.id = m.user_id
            where m.org_id = $1 order by m.created_at`,
          [orgId],
        )
      ).rows;
      const projects = (
        await client.query(
          `select id, name, status, created_at from projects where org_id = $1 order by created_at`,
          [orgId],
        )
      ).rows;
      const counts: Record<string, number> = {};
      for (const t of ['projects', 'tasks', 'rfis', 'assets', 'subscription_invoices']) {
        counts[t] = await this.count(client, t);
      }
      return {
        exportedAt: new Date().toISOString(),
        org,
        subscription,
        invoices,
        members,
        projects,
        counts,
      };
    });
  }

  /** The org's closure state, or `active` when there is no live closure request. */
  async status(ctx: RequestContext): Promise<ClosureStatus> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `select status, reason, requested_at, scheduled_purge_at from org_closures where org_id = $1`,
          [orgId],
        )
      ).rows[0] as
        | { status: ClosureStatus['status']; reason: string | null; requested_at: string; scheduled_purge_at: string }
        | undefined;
      if (!row || row.status === 'canceled') return { status: 'active' };
      return {
        status: row.status,
        requestedAt: row.requested_at,
        scheduledPurgeAt: row.scheduled_purge_at,
        reason: row.reason,
      };
    });
  }

  /**
   * Begin offboarding: cancel the subscription and record a closure with a
   * {@link GRACE_DAYS}-day purge date. Data is NOT destroyed here — the org can
   * reopen within the grace period; the actual purge is a separate, deliberate
   * operation. Idempotent: a second close refreshes the grace window.
   */
  async close(ctx: RequestContext, reason?: string): Promise<ClosureStatus> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const sub = (
        await client.query(`select id, status from subscriptions where org_id = $1`, [orgId])
      ).rows[0] as { id: string; status: string } | undefined;
      // Cancel the subscription (if any) so billing stops immediately.
      if (sub && sub.status !== 'canceled') {
        await client.query(
          `update subscriptions set status = 'canceled', canceled_at = now() where org_id = $1`,
          [orgId],
        );
        await client.query(
          `insert into subscription_events (org_id, subscription_id, event, from_status, to_status, detail, actor_id)
             values (current_org_id(), $1, 'canceled', $2, 'canceled', $3, $4)`,
          [sub.id, sub.status, JSON.stringify({ via: 'account_closure' }), ctx.userId],
        );
      }
      const row = (
        await client.query(
          `insert into org_closures (org_id, status, reason, requested_by, scheduled_purge_at)
             values (current_org_id(), 'pending', $1, $2, now() + make_interval(days => $3))
           on conflict (org_id) do update
             set status = 'pending', reason = excluded.reason, requested_by = excluded.requested_by,
                 requested_at = now(), scheduled_purge_at = now() + make_interval(days => $3),
                 reopened_at = null
           returning status, reason, requested_at, scheduled_purge_at`,
          [reason ?? null, ctx.userId, GRACE_DAYS],
        )
      ).rows[0] as { status: ClosureStatus['status']; reason: string | null; requested_at: string; scheduled_purge_at: string };
      return {
        status: row.status,
        reason: row.reason,
        requestedAt: row.requested_at,
        scheduledPurgeAt: row.scheduled_purge_at,
      };
    });
  }

  /**
   * Reverse a pending closure within the grace period: the closure is marked
   * canceled and the subscription is reactivated. Refused once purged or when
   * there is no pending closure.
   */
  async reopen(ctx: RequestContext): Promise<ClosureStatus> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `select status, scheduled_purge_at from org_closures where org_id = $1`,
          [orgId],
        )
      ).rows[0] as { status: string; scheduled_purge_at: string } | undefined;
      if (!row || row.status !== 'pending') {
        throw new BadRequestException('No pending account closure to reopen');
      }
      if (Date.parse(row.scheduled_purge_at) <= Date.now()) {
        throw new BadRequestException('The grace period has lapsed; this account can no longer be reopened');
      }
      await client.query(
        `update org_closures set status = 'canceled', reopened_at = now() where org_id = $1`,
        [orgId],
      );
      // Reactivate the subscription (canceled → active is a legal transition).
      const sub = (
        await client.query(`select id from subscriptions where org_id = $1`, [orgId])
      ).rows[0] as { id: string } | undefined;
      if (sub) {
        await client.query(
          `update subscriptions set status = 'active', canceled_at = null where org_id = $1`,
          [orgId],
        );
        await client.query(
          `insert into subscription_events (org_id, subscription_id, event, from_status, to_status, detail, actor_id)
             values (current_org_id(), $1, 'resumed', 'canceled', 'active', $2, $3)`,
          [sub.id, JSON.stringify({ via: 'account_reopen' }), ctx.userId],
        );
      }
      if (!sub) throw new NotFoundException('This organization has no subscription');
      return { status: 'active' };
    });
  }

  /**
   * Irreversibly purge THIS org once its closure grace has lapsed. The org can
   * only ever purge itself (the org id is the caller's own), and the underlying
   * SECURITY DEFINER function re-checks the precondition, so a live or
   * in-grace tenant can never be erased. Reads the closure first only to return
   * a precise error.
   */
  async purgeSelf(ctx: RequestContext): Promise<PurgeResult> {
    const orgId = this.requireOrg(ctx);
    // Precise, tenant-scoped pre-check for a friendly error message.
    const closure = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      return (
        await client.query(`select status, scheduled_purge_at from org_closures where org_id = $1`, [orgId])
      ).rows[0] as { status: string; scheduled_purge_at: string } | undefined;
    });
    if (!closure || closure.status !== 'pending') {
      throw new BadRequestException('Close the account first — there is no pending closure to purge');
    }
    if (Date.parse(closure.scheduled_purge_at) > Date.now()) {
      throw new BadRequestException(
        `The grace period has not elapsed; this account becomes purgeable at ${closure.scheduled_purge_at}`,
      );
    }
    return this.purgeOrg(orgId);
  }

  /**
   * Platform sweep: purge every org whose closure grace has lapsed. Runs with NO
   * tenant context — the SECURITY DEFINER functions span tenants and enforce the
   * precondition themselves. Driven by the platform purge endpoint on a cadence.
   */
  async purgeEligible(): Promise<{ count: number; purged: PurgeResult[] }> {
    const eligible = await this.db.query<{ org_id: string }>(
      `select org_id from list_purgeable_orgs()`,
    );
    const purged: PurgeResult[] = [];
    for (const row of eligible) {
      const r = await this.purgeOrg(row.org_id);
      if (r.purged) purged.push(r);
    }
    return { count: purged.length, purged };
  }

  /** Invoke the guarded purge for one org id (no tenant context required). */
  private async purgeOrg(orgId: string): Promise<PurgeResult> {
    const row = (
      await this.db.query<{ purged: boolean; org_name: string | null; row_counts: Record<string, number> }>(
        `select purged, org_name, row_counts from purge_closed_org($1)`,
        [orgId],
      )
    )[0];
    return {
      orgId,
      purged: row?.purged ?? false,
      orgName: row?.org_name ?? null,
      rowCounts: row?.row_counts ?? {},
    };
  }
}
