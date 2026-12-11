import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import { CreateIssueDto } from './dto/create-issue.dto';
import { UpdateIssueDto } from './dto/update-issue.dto';
import { issueAnalytics, type IssueAnalytics, type IssueAnalyticsRow } from './issues.util';

export interface Issue {
  id: string;
  project_id: string;
  raised_by: string | null;
  assignee_id: string | null;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  media_asset_id: string | null;
  corrective_action: string | null;
  resolved_by: string | null;
  verified_by: string | null;
  version: number;
  created_at: string;
}

const COLS = `id, project_id, raised_by, assignee_id, title, description, severity, status,
  media_asset_id, corrective_action, resolved_by, verified_by, version, created_at`;

const TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['resolved', 'open', 'closed'],
  resolved: ['verified', 'in_progress'],
  verified: ['closed', 'in_progress'],
  closed: ['in_progress'],
};

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class IssuesService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isProjectMember(client: PoolClient, projectId: string, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from project_members
             where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  async create(ctx: Ctx, dto: CreateIssueDto, idempotencyKey?: string): Promise<Issue> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (idempotencyKey) {
        const prior = (
          await client.query(
            `select detail from sync_operations where user_id = current_user_id() and client_op_id = $1`,
            [idempotencyKey],
          )
        ).rows[0] as { detail: { issueId: string } } | undefined;
        if (prior?.detail?.issueId) {
          const existing = (await client.query(`select ${COLS} from issues where id = $1`, [prior.detail.issueId]))
            .rows[0] as Issue | undefined;
          if (existing) return existing;
        }
      }

      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      if (dto.assigneeId && !(await this.isProjectMember(client, dto.projectId, dto.assigneeId))) {
        throw new BadRequestException('Assignee is not a member of this project');
      }
      if (dto.mediaAssetId) {
        const ok = (
          await client.query('select 1 from media_assets where id = $1 and project_id = $2', [
            dto.mediaAssetId,
            dto.projectId,
          ])
        ).rows.length;
        if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
      }

      const issue = (
        await client.query(
          `insert into issues
             (org_id, project_id, raised_by, assignee_id, title, description, severity, media_asset_id, geo)
           values (current_org_id(), $1, current_user_id(), $2, $3, $4, coalesce($5,'medium'), $6,
             case when $7::float8 is null or $8::float8 is null then null
                  else ST_SetSRID(ST_MakePoint($7::float8,$8::float8),4326)::geography end)
           returning ${COLS}`,
          [
            dto.projectId, dto.assigneeId ?? null, dto.title, dto.description ?? null,
            dto.severity ?? null, dto.mediaAssetId ?? null, dto.lng ?? null, dto.lat ?? null,
          ],
        )
      ).rows[0] as Issue;

      if (idempotencyKey) {
        await client.query(
          `insert into sync_operations (org_id, user_id, client_op_id, resource_type, status, detail)
             values (current_org_id(), current_user_id(), $1, 'issue', 'applied', $2)
           on conflict (user_id, client_op_id) do nothing`,
          [idempotencyKey, JSON.stringify({ issueId: issue.id })],
        );
      }
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'issue.create', 'issue', $1, $2)`,
        [issue.id, JSON.stringify(issue)],
      );
      return issue;
    });
  }

  async listForProject(ctx: Ctx, projectId: string): Promise<Issue[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${COLS} from issues
             where project_id = $1 and deleted_at is null order by created_at desc`,
          [projectId],
        )
        .then((r) => r.rows as Issue[]),
    );
  }

  /** Punch-list analytics for one project: status/severity mix, serious queue, aging. */
  async analytics(ctx: Ctx, projectId: string): Promise<IssueAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select status, severity, created_at from issues
             where project_id = $1 and deleted_at is null`,
          [projectId],
        )
        .then((r) => r.rows as IssueAnalyticsRow[]),
    );
    return issueAnalytics(rows, new Date().toISOString());
  }

  async listAssignedToMe(ctx: Ctx): Promise<Issue[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${COLS} from issues
             where assignee_id = current_user_id() and deleted_at is null order by created_at desc`,
        )
        .then((r) => r.rows as Issue[]),
    );
  }

  async get(ctx: Ctx, id: string): Promise<Issue> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from issues where id = $1`, [id]).then((x) => x.rows[0] as Issue | undefined),
    );
    if (!r) throw new NotFoundException('Issue not found');
    return r;
  }

  async update(ctx: Ctx, id: string, dto: UpdateIssueDto, expectedVersion: number): Promise<Issue> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) {
      throw new BadRequestException('If-Match header with the current version is required');
    }

    const current = await this.get(ctx, id);
    if (current.version !== expectedVersion) {
      throw new ConflictException('Issue was modified by someone else — refetch and retry');
    }

    const targetStatus = dto.status && dto.status !== current.status ? dto.status : null;
    if (targetStatus) {
      const allowed = TRANSITIONS[current.status] ?? [];
      if (!allowed.includes(targetStatus)) {
        throw new BadRequestException(`Invalid status transition: ${current.status} → ${targetStatus}`);
      }
      if (targetStatus === 'resolved') {
        const corrective = dto.correctiveAction ?? current.corrective_action;
        if (!corrective) throw new BadRequestException('A corrective action is required to resolve');
      }
      if (targetStatus === 'verified') {
        const canVerify = await this.permissions.has({ orgId, userId: ctx.userId }, 'issue:verify');
        if (!canVerify) throw new ForbiddenException('issue:verify is required to verify resolution');
      }
    }

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (dto.assigneeId !== undefined && dto.assigneeId !== current.assignee_id && dto.assigneeId) {
        if (!(await this.isProjectMember(client, current.project_id, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this project');
        }
      }
      const updated = (
        await client.query(
          `update issues set
             title = coalesce($2, title),
             description = coalesce($3, description),
             severity = coalesce($4, severity),
             status = coalesce($5, status),
             assignee_id = case when $6::boolean then $7 else assignee_id end,
             corrective_action = coalesce($8, corrective_action),
             resolved_by = case when $5 = 'resolved' then current_user_id() else resolved_by end,
             resolved_at = case when $5 = 'resolved' then now() else resolved_at end,
             verified_by = case when $5 = 'verified' then current_user_id() else verified_by end,
             verified_at = case when $5 = 'verified' then now() else verified_at end,
             version = version + 1
           where id = $1 and version = $9
           returning ${COLS}`,
          [
            id, dto.title ?? null, dto.description ?? null, dto.severity ?? null,
            targetStatus, dto.assigneeId !== undefined, dto.assigneeId ?? null,
            dto.correctiveAction ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Issue | undefined;
      if (!updated) throw new ConflictException('Concurrent modification — refetch and retry');

      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, before, after)
           values (current_org_id(), current_user_id(), 'issue.update', 'issue', $1, $2, $3)`,
        [id, JSON.stringify(current), JSON.stringify(updated)],
      );
      return updated;
    });
  }
}
