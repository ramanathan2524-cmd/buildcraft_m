import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { ListAuditDto } from './dto/audit.dto';

export interface AuditEntry {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  before: unknown;
  after: unknown;
  created_at: string;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Page through the tenant's audit trail, newest first. Offset pagination keeps
   * the keyset-precision pitfalls out of an admin viewer; `hasMore` is derived by
   * reading one extra row. RLS restricts rows to the active org.
   */
  async list(ctx: Ctx, f: ListAuditDto): Promise<{ items: AuditEntry[]; limit: number; offset: number; hasMore: boolean }> {
    const orgId = this.requireOrg(ctx);
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
    const offset = Math.max(f.offset ?? 0, 0);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where: string[] = ['al.org_id = current_org_id()'];
      const params: unknown[] = [];
      if (f.resourceType) { params.push(f.resourceType); where.push(`al.resource_type = $${params.length}`); }
      if (f.resourceId) { params.push(f.resourceId); where.push(`al.resource_id = $${params.length}`); }
      if (f.actorId) { params.push(f.actorId); where.push(`al.actor_id = $${params.length}`); }
      if (f.action) { params.push(`${f.action}%`); where.push(`al.action like $${params.length}`); }
      if (f.since) { params.push(f.since); where.push(`al.created_at >= $${params.length}`); }
      if (f.until) { params.push(f.until); where.push(`al.created_at <= $${params.length}`); }
      params.push(limit + 1);
      const limitIdx = params.length;
      params.push(offset);
      const rows = (
        await client.query(
          `select al.id, al.action, al.resource_type, al.resource_id, al.actor_id,
                  u.display_name as actor_name, u.email as actor_email,
                  al.before, al.after, al.created_at
             from audit_log al
             left join app_users u on u.id = al.actor_id
            where ${where.join(' and ')}
            order by al.created_at desc, al.id desc
            limit $${limitIdx} offset $${params.length}`,
          params,
        )
      ).rows as AuditEntry[];
      const hasMore = rows.length > limit;
      return { items: hasMore ? rows.slice(0, limit) : rows, limit, offset, hasMore };
    });
  }

  /** Distinct resource types and action prefixes seen in this org, to drive filter UIs. */
  async facets(ctx: Ctx): Promise<{ resourceTypes: string[]; actions: string[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const resourceTypes = (
        await client.query(`select distinct resource_type from audit_log where org_id = current_org_id() order by 1`)
      ).rows.map((r) => (r as { resource_type: string }).resource_type);
      // The action "family" (text before the first dot), e.g. invoice, membership, rfq.
      const actions = (
        await client.query(
          `select distinct split_part(action, '.', 1) as family from audit_log where org_id = current_org_id() order by 1`,
        )
      ).rows.map((r) => (r as { family: string }).family);
      return { resourceTypes, actions };
    });
  }
}
