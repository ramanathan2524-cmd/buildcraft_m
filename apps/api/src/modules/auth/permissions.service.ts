import { Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';

/**
 * Resolves a user's EFFECTIVE permission keys within the active organization,
 * from (membership → membership_roles → role_permissions → permissions) plus
 * any non-expired access_grants. Deny-by-default: an empty set means no access.
 * Runs inside tenant context so RLS applies.
 */
@Injectable()
export class PermissionsService {
  constructor(private readonly db: DbService) {}

  async effectivePermissions(ctx: { orgId: string; userId: string }): Promise<Set<string>> {
    const rows = await this.db.withTenant(ctx, (client) =>
      client
        .query(
          `select distinct p.key
             from memberships m
             join membership_roles mr on mr.membership_id = m.id
             join role_permissions rp on rp.role_id = mr.role_id
             join permissions p on p.id = rp.permission_id
            where m.org_id = current_org_id()
              and m.user_id = $1
              and m.status = 'active'
           union
           select ag.permission_key as key
             from access_grants ag
            where ag.org_id = current_org_id()
              and ag.user_id = $1
              and (ag.expires_at is null or ag.expires_at > now())`,
          [ctx.userId],
        )
        .then((r) => r.rows as { key: string }[]),
    );
    return new Set(rows.map((r) => r.key));
  }

  async has(ctx: { orgId: string; userId: string }, permission: string): Promise<boolean> {
    const perms = await this.effectivePermissions(ctx);
    return perms.has(permission);
  }
}
