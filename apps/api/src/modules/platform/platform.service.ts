import { Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';

export interface PlatformOverview {
  totalOrgs: number;
  subscriptions: {
    active: number;
    trialing: number;
    pastDue: number;
    suspended: number;
    canceled: number;
  };
  pendingPurges: number;
  mrrCents: number;
}

export interface PlatformOrg {
  orgId: string;
  name: string;
  slug: string;
  planCode: string | null;
  status: string | null;
  seats: number | null;
  createdAt: string;
  closureStatus: string;
}

/**
 * Cross-tenant operational reporting for running the SaaS. Every query goes
 * through a SECURITY DEFINER aggregate (the runtime role is RLS-confined to one
 * tenant), so these run with NO tenant context. Reached only via the
 * platform-key-guarded controller.
 */
@Injectable()
export class PlatformService {
  constructor(private readonly db: DbService) {}

  async overview(): Promise<PlatformOverview> {
    const r = (
      await this.db.query<{
        total_orgs: string;
        active_subs: string;
        trialing_subs: string;
        past_due_subs: string;
        suspended_subs: string;
        canceled_subs: string;
        pending_purges: string;
        mrr_cents: string;
      }>(`select * from platform_overview()`)
    )[0];
    return {
      totalOrgs: Number(r.total_orgs),
      subscriptions: {
        active: Number(r.active_subs),
        trialing: Number(r.trialing_subs),
        pastDue: Number(r.past_due_subs),
        suspended: Number(r.suspended_subs),
        canceled: Number(r.canceled_subs),
      },
      pendingPurges: Number(r.pending_purges),
      mrrCents: Number(r.mrr_cents),
    };
  }

  async organizations(limit = 200): Promise<PlatformOrg[]> {
    const rows = await this.db.query<{
      org_id: string;
      name: string;
      slug: string;
      plan_code: string | null;
      status: string | null;
      seats: number | null;
      created_at: string;
      closure_status: string;
    }>(`select * from platform_organizations($1)`, [limit]);
    return rows.map((r) => ({
      orgId: r.org_id,
      name: r.name,
      slug: r.slug,
      planCode: r.plan_code,
      status: r.status,
      seats: r.seats,
      createdAt: r.created_at,
      closureStatus: r.closure_status,
    }));
  }
}
