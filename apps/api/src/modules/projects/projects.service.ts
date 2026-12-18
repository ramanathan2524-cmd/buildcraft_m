import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { AddProjectMemberDto } from './dto/add-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';

export interface Project {
  id: string;
  name: string;
  type: string;
  status: string;
  address: string | null;
  created_at: string;
}

export interface ProjectMember {
  user_id: string;
  display_name: string | null;
  email: string | null;
  project_role: string;
  status: string;
  created_at: string;
}

const PROJECT_COLS = 'id, name, type, status, address, created_at';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly db: DbService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  /** Lists projects in the active org (RLS scopes rows to the tenant). */
  async list(ctx: { orgId: string | null; userId: string }): Promise<Project[]> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${PROJECT_COLS} from projects where deleted_at is null order by created_at desc`)
        .then((r) => r.rows as Project[]),
    );
  }

  /**
   * Lists only the projects the caller is an ACTIVE member of — the view a
   * worker or site engineer needs on mobile, where `project:read` would
   * otherwise expose every project in the org. Scoped by project_members, not
   * just the tenant.
   */
  async listMine(ctx: { orgId: string | null; userId: string }): Promise<Project[]> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${PROJECT_COLS.split(', ').map((c) => `p.${c}`).join(', ')}
             from projects p
             join project_members pm on pm.project_id = p.id
            where p.deleted_at is null
              and pm.user_id = current_user_id()
              and pm.status = 'active'
            order by p.created_at desc`,
        )
        .then((r) => r.rows as Project[]),
    );
  }

  /** Creates a project. org_id is forced to current_org_id() — never client-supplied. */
  async create(
    ctx: { orgId: string | null; userId: string },
    dto: CreateProjectDto,
  ): Promise<Project> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, async (client) => {
      // Entitlement gate (phase 8): block creation once the plan's project limit
      // is reached, or when the subscription is not active. No-op for orgs with
      // no subscription or an unlimited plan, so existing tenants are unaffected.
      await this.subscriptions.assertCanCreateProject(client, ctx.orgId!);
      const rows = await client
        .query(
          `insert into projects (org_id, name, type, address, created_by)
             values (current_org_id(), $1, coalesce($2,'residential'), $3, $4)
           returning ${PROJECT_COLS}`,
          [dto.name, dto.type ?? null, dto.address ?? null, ctx.userId],
        )
        .then((r) => r.rows as Project[]);
      const project = rows[0];
      // Enrol the creator as a member of the project they just created, so that
      // project-scoped writes (estimates, RFQs, submittals, …) — which require
      // active project membership — work for them without a separate enrolment
      // step. Without this an owner could create a project yet be unable to act
      // in it. Idempotent via the (project_id, user_id) upsert.
      await client.query(
        `insert into project_members (org_id, project_id, user_id, project_role, status)
           values (current_org_id(), $1, $2, 'OrganizationOwner', 'active')
         on conflict (project_id, user_id)
           do update set status = 'active'`,
        [project.id, ctx.userId],
      );
      // Audit the creation within the same transaction (append-only).
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), $1, 'project.create', 'project', $2, $3)`,
        [ctx.userId, project.id, JSON.stringify(project)],
      );
      return project;
    });
  }

  private requireOrg(ctx: { orgId: string | null }): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /** Enrolment list for a project. Visible only if the caller can see the project. */
  async listMembers(ctx: { orgId: string | null; userId: string }, projectId: string): Promise<ProjectMember[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      // RLS (incl. project scope) governs whether this project is visible.
      if ((await client.query('select 1 from projects where id = $1', [projectId])).rows.length === 0) {
        throw new NotFoundException('Project not found');
      }
      return client
        .query(
          `select pm.user_id, u.display_name, u.email, pm.project_role, pm.status, pm.created_at
             from project_members pm
             join app_users u on u.id = pm.user_id
            where pm.project_id = $1
            order by u.display_name nulls last, pm.created_at`,
          [projectId],
        )
        .then((r) => r.rows as ProjectMember[]);
    });
  }

  /** Enrol an org member onto a project. The user must already be an active org member. */
  async addMember(
    ctx: { orgId: string | null; userId: string },
    projectId: string,
    dto: AddProjectMemberDto,
  ): Promise<ProjectMember> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if ((await client.query('select 1 from projects where id = $1', [projectId])).rows.length === 0) {
        throw new NotFoundException('Project not found');
      }
      const member = (
        await client.query(
          `select 1 from memberships where user_id = $1 and org_id = current_org_id() and status = 'active'`,
          [dto.userId],
        )
      ).rows.length;
      if (!member) throw new BadRequestException('User is not an active member of this organization');

      await client.query(
        `insert into project_members (org_id, project_id, user_id, project_role, status)
           values (current_org_id(), $1, $2, coalesce($3,'Member'), 'active')
         on conflict (project_id, user_id)
           do update set status = 'active', project_role = coalesce($3, project_members.project_role)`,
        [projectId, dto.userId, dto.projectRole ?? null],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), $1, 'project.member.add', 'project', $2)`,
        [ctx.userId, projectId],
      );
      const row = (
        await client.query(
          `select pm.user_id, u.display_name, u.email, pm.project_role, pm.status, pm.created_at
             from project_members pm join app_users u on u.id = pm.user_id
            where pm.project_id = $1 and pm.user_id = $2`,
          [projectId, dto.userId],
        )
      ).rows[0] as ProjectMember;
      return row;
    });
  }

  /** Remove (revoke) an enrolment. Idempotent-ish: 404 if there was none to remove. */
  async removeMember(
    ctx: { orgId: string | null; userId: string },
    projectId: string,
    userId: string,
  ): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const del = await client.query('delete from project_members where project_id = $1 and user_id = $2', [projectId, userId]);
      if (del.rowCount === 0) throw new NotFoundException('That user is not a member of this project');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), $1, 'project.member.remove', 'project', $2)`,
        [ctx.userId, projectId],
      );
    });
  }
}
