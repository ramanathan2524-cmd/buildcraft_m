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
import { CreateNcrDto, UpdateNcrDto } from './dto/ncrs.dto';
import { buildNcrCloseWorklist, NcrWorklistItem, NcrWorklistRow } from './ncrs.util';

export interface Ncr {
  id: string;
  project_id: string;
  number: string;
  title: string;
  description: string;
  severity: string;
  source: string;
  inspection_id: string | null;
  media_asset_id: string | null;
  raised_by: string | null;
  assignee_id: string | null;
  root_cause: string | null;
  disposition: string | null;
  corrective_action: string | null;
  preventive_action: string | null;
  due_date: string | null;
  status: string;
  resolved_by: string | null;
  verified_by: string | null;
  closed_by: string | null;
  version: number;
  created_at: string;
}

const COLS = `id, project_id, number, title, description, severity, source, inspection_id,
  media_asset_id, raised_by, assignee_id, root_cause, disposition, corrective_action,
  preventive_action, due_date, status, resolved_by, verified_by, closed_by, version, created_at`;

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
export class NcrsService {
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
          `select 1 from project_members where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  async create(ctx: Ctx, dto: CreateNcrDto): Promise<Ncr> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (dto.assigneeId && !(await this.isProjectMember(client, dto.projectId, dto.assigneeId))) {
            throw new BadRequestException('Assignee is not a member of this project');
          }
          if (dto.mediaAssetId) {
            const ok = (await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
          }
          if (dto.inspectionId) {
            const ok = (await client.query('select 1 from inspections where id = $1 and project_id = $2', [dto.inspectionId, dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('inspectionId not found on this project');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from ncrs where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `NCR-${String(maxSeq + 1).padStart(3, '0')}`;
          const ncr = (
            await client.query(
              `insert into ncrs (org_id, project_id, number, title, description, severity, source, inspection_id, media_asset_id, raised_by, assignee_id, due_date)
                 values (current_org_id(), $1, $2, $3, $4, coalesce($5,'major'), coalesce($6,'observation'), $7, $8, current_user_id(), $9, $10)
               returning ${COLS}`,
              [dto.projectId, number, dto.title, dto.description, dto.severity ?? null, dto.source ?? null, dto.inspectionId ?? null, dto.mediaAssetId ?? null, dto.assigneeId ?? null, dto.dueDate ?? null],
            )
          ).rows[0] as Ncr;
          await client.query(
            `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
               values (current_org_id(), current_user_id(), 'ncr.create', 'ncr', $1)`,
            [ncr.id],
          );
          return ncr;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an NCR number — please retry');
  }

  async list(ctx: Ctx, projectId: string): Promise<Ncr[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from ncrs where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Ncr[]),
    );
  }

  /**
   * The actionable close-out worklist: active NCRs (open / in_progress) with a
   * `due_date` that are overdue or due soon, most-urgent-first. `scope: 'mine'`
   * narrows to NCRs assigned to the caller; `projectId` narrows to one project.
   */
  async closeDue(ctx: Ctx, opts: { projectId?: string; scope?: string } = {}): Promise<NcrWorklistItem[]> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where: string[] = [`status in ('open','in_progress')`, `due_date is not null`];
      const params: unknown[] = [];
      if (opts.projectId) {
        params.push(opts.projectId);
        where.push(`project_id = $${params.length}`);
      }
      if (opts.scope === 'mine') {
        params.push(ctx.userId);
        where.push(`assignee_id = $${params.length}`);
      }
      const rows = (
        await client.query(
          `select id, number, title, project_id, severity, assignee_id, status, due_date
             from ncrs where ${where.join(' and ')}`,
          params,
        )
      ).rows as NcrWorklistRow[];
      return buildNcrCloseWorklist(rows, now);
    });
  }

  async get(ctx: Ctx, id: string): Promise<Ncr> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from ncrs where id = $1`, [id]).then((x) => x.rows[0] as Ncr | undefined),
    );
    if (!r) throw new NotFoundException('NCR not found');
    return r;
  }

  async update(ctx: Ctx, id: string, dto: UpdateNcrDto, expectedVersion: number): Promise<Ncr> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');

    const current = await this.get(ctx, id);
    if (current.version !== expectedVersion) throw new ConflictException('NCR changed — refetch and retry');

    const target = dto.status && dto.status !== current.status ? dto.status : null;
    if (target) {
      const allowed = TRANSITIONS[current.status] ?? [];
      if (!allowed.includes(target)) throw new BadRequestException(`Invalid status transition: ${current.status} → ${target}`);
      if (target === 'resolved') {
        const disposition = dto.disposition ?? current.disposition;
        const corrective = dto.correctiveAction ?? current.corrective_action;
        if (!disposition) throw new BadRequestException('A disposition is required to resolve an NCR');
        if (!corrective) throw new BadRequestException('A corrective action is required to resolve an NCR');
      }
      if (target === 'verified') {
        const canVerify = await this.permissions.has({ orgId, userId: ctx.userId }, 'ncr:verify');
        if (!canVerify) throw new ForbiddenException('ncr:verify is required to verify an NCR');
        if (current.raised_by === ctx.userId) throw new ForbiddenException('The person who raised the NCR cannot verify it (maker-checker)');
      }
    }

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (dto.assigneeId !== undefined && dto.assigneeId && dto.assigneeId !== current.assignee_id) {
        if (!(await this.isProjectMember(client, current.project_id, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this project');
        }
      }
      const updated = (
        await client.query(
          `update ncrs set
             title = coalesce($2, title),
             description = coalesce($3, description),
             severity = coalesce($4, severity),
             status = coalesce($5, status),
             assignee_id = case when $6::boolean then $7 else assignee_id end,
             disposition = coalesce($8, disposition),
             root_cause = coalesce($9, root_cause),
             corrective_action = coalesce($10, corrective_action),
             preventive_action = coalesce($11, preventive_action),
             due_date = coalesce($12, due_date),
             resolved_by = case when $5 = 'resolved' then current_user_id() else resolved_by end,
             resolved_at = case when $5 = 'resolved' then now() else resolved_at end,
             verified_by = case when $5 = 'verified' then current_user_id() else verified_by end,
             verified_at = case when $5 = 'verified' then now() else verified_at end,
             closed_by = case when $5 = 'closed' then current_user_id() else closed_by end,
             closed_at = case when $5 = 'closed' then now() else closed_at end,
             version = version + 1
           where id = $1 and version = $13 returning ${COLS}`,
          [
            id, dto.title ?? null, dto.description ?? null, dto.severity ?? null, target,
            dto.assigneeId !== undefined, dto.assigneeId ?? null, dto.disposition ?? null,
            dto.rootCause ?? null, dto.correctiveAction ?? null, dto.preventiveAction ?? null,
            dto.dueDate ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Ncr | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'ncr', $1)`,
        [id, target ? `ncr.${target}` : 'ncr.update'],
      );
      return updated;
    });
  }
}
