import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { SetMemberRoleDto } from './dto/memberships.dto';

/** The key of the system role that holds every permission. */
const OWNER_ROLE = 'OrganizationOwner';

export interface Member {
  user_id: string;
  display_name: string | null;
  email: string | null;
  primary_role: string;
  status: string;
  roles: string[];
  created_at: string;
}
export interface Role {
  id: string;
  key: string;
  name: string;
  is_system: boolean;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}
interface MembershipRow {
  id: string;
  user_id: string;
  primary_role: string;
  status: string;
}

@Injectable()
export class MembershipsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  async list(ctx: Ctx): Promise<Member[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select m.user_id, u.display_name, u.email, m.primary_role, m.status, m.created_at,
                  coalesce(array_agg(r.key order by r.key) filter (where r.key is not null), '{}') as roles
             from memberships m
             join app_users u on u.id = m.user_id
             left join membership_roles mr on mr.membership_id = m.id
             left join roles r on r.id = mr.role_id
            where m.org_id = current_org_id()
            group by m.user_id, u.display_name, u.email, m.primary_role, m.status, m.created_at
            order by u.display_name nulls last, u.email`,
        )
        .then((res) => res.rows as Member[]),
    );
  }

  /** Roles assignable in this org: the global system roles + any org-defined ones. */
  async listRoles(ctx: Ctx): Promise<Role[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select id, key, name, is_system from roles
            where org_id = current_org_id() or org_id is null
            order by is_system desc, name`,
        )
        .then((res) => res.rows as Role[]),
    );
  }

  private async loadMember(client: PoolClient, userId: string): Promise<MembershipRow> {
    const row = (
      await client.query(
        `select id, user_id, primary_role, status from memberships where user_id = $1 and org_id = current_org_id()`,
        [userId],
      )
    ).rows[0] as MembershipRow | undefined;
    if (!row) throw new NotFoundException('Member not found in this organization');
    return row;
  }

  /** Does this membership currently hold the owner role? */
  private async holdsOwner(client: PoolClient, membershipId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from membership_roles mr join roles r on r.id = mr.role_id
            where mr.membership_id = $1 and r.key = $2 limit 1`,
          [membershipId, OWNER_ROLE],
        )
      ).rows.length > 0
    );
  }

  /** Count of ACTIVE members in the org who hold the owner role. */
  private async activeOwnerCount(client: PoolClient): Promise<number> {
    return Number(
      (
        await client.query(
          `select count(distinct m.id) as c
             from memberships m
             join membership_roles mr on mr.membership_id = m.id
             join roles r on r.id = mr.role_id
            where m.org_id = current_org_id() and m.status = 'active' and r.key = $1`,
          [OWNER_ROLE],
        )
      ).rows[0].c,
    );
  }

  /** Guard against removing the organization's last active owner. */
  private async assertNotLastOwner(client: PoolClient, m: MembershipRow): Promise<void> {
    if (m.status === 'active' && (await this.holdsOwner(client, m.id)) && (await this.activeOwnerCount(client)) <= 1) {
      throw new ConflictException('Cannot remove the last active organization owner');
    }
  }

  async setRole(ctx: Ctx, userId: string, dto: SetMemberRoleDto): Promise<Member> {
    const orgId = this.requireOrg(ctx);
    if (userId === ctx.userId) throw new ForbiddenException('You cannot change your own role');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const m = await this.loadMember(client, userId);
      const role = (
        await client.query(
          `select id from roles where key = $1 and (org_id = current_org_id() or org_id is null)
             order by (org_id is null) limit 1`,
          [dto.roleKey],
        )
      ).rows[0] as { id: string } | undefined;
      if (!role) throw new BadRequestException(`Unknown role: ${dto.roleKey}`);
      // Demoting the last owner away from owner would orphan the org.
      if (dto.roleKey !== OWNER_ROLE) await this.assertNotLastOwner(client, m);
      // Single primary role: replace any existing grants with the chosen one.
      await client.query('delete from membership_roles where membership_id = $1', [m.id]);
      await client.query('insert into membership_roles (membership_id, role_id) values ($1, $2)', [m.id, role.id]);
      await client.query(`update memberships set primary_role = $2,
        project_scoped = project_scoped or $2 = 'Client', updated_at = now() where id = $1`, [m.id, dto.roleKey]);
      await this.audit(client, userId, `membership.role.${dto.roleKey}`);
      return this.one(client, userId);
    });
  }

  async suspend(ctx: Ctx, userId: string): Promise<Member> {
    return this.statusChange(ctx, userId, 'suspended', ['active']);
  }

  async reactivate(ctx: Ctx, userId: string): Promise<Member> {
    return this.statusChange(ctx, userId, 'active', ['suspended']);
  }

  async revoke(ctx: Ctx, userId: string): Promise<Member> {
    return this.statusChange(ctx, userId, 'revoked', ['active', 'suspended']);
  }

  private async statusChange(ctx: Ctx, userId: string, to: string, allowedFrom: string[]): Promise<Member> {
    const orgId = this.requireOrg(ctx);
    if (userId === ctx.userId && to !== 'active') throw new ForbiddenException('You cannot suspend or revoke your own membership');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const m = await this.loadMember(client, userId);
      if (!allowedFrom.includes(m.status)) throw new BadRequestException(`Cannot move a ${m.status} membership to ${to}`);
      if (to !== 'active') await this.assertNotLastOwner(client, m);
      await client.query(
        `update memberships set status = $2, updated_at = now(),
           revoked_at = case when $2 = 'revoked' then now() else null end
         where id = $1`,
        [m.id, to],
      );
      await this.audit(client, userId, `membership.${to}`);
      return this.one(client, userId);
    });
  }

  private async audit(client: PoolClient, targetUserId: string, action: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $2, 'membership', $1)`,
      [targetUserId, action],
    );
  }

  private async one(client: PoolClient, userId: string): Promise<Member> {
    return (
      await client.query(
        `select m.user_id, u.display_name, u.email, m.primary_role, m.status, m.created_at,
                coalesce(array_agg(r.key order by r.key) filter (where r.key is not null), '{}') as roles
           from memberships m
           join app_users u on u.id = m.user_id
           left join membership_roles mr on mr.membership_id = m.id
           left join roles r on r.id = mr.role_id
          where m.org_id = current_org_id() and m.user_id = $1
          group by m.user_id, u.display_name, u.email, m.primary_role, m.status, m.created_at`,
        [userId],
      )
    ).rows[0] as Member;
  }
}
