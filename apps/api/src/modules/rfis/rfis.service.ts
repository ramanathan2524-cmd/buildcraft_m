import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { AnswerRfiDto, CreateRfiDto, UpdateRfiDto } from './dto/rfis.dto';
import {
  buildRfiResponseWorklist,
  rfiResponseState,
  type RfiResponse,
  type RfiWorklistItem,
  type RfiWorklistRow,
} from './rfis.util';

export interface Rfi {
  id: string;
  project_id: string;
  number: string;
  subject: string;
  question: string;
  drawing_id: string | null;
  assignee_id: string | null;
  status: string;
  priority: string;
  answer: string | null;
  answered_by: string | null;
  closed_by: string | null;
  due_date: string | null;
  answered_at: string | null;
  version: number;
  created_at: string;
}

export type RfiWithResponse = Rfi & { response: RfiResponse };

const COLS = `id, project_id, number, subject, question, drawing_id, assignee_id, status,
  priority, answer, answered_by, closed_by, due_date, answered_at, version, created_at`;

/** Attach the computed day-granular response (due/overdue) state to an RFI. */
function withResponse(rfi: Rfi, nowIso: string): RfiWithResponse {
  return { ...rfi, response: rfiResponseState(rfi, nowIso) };
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class RfisService {
  constructor(private readonly db: DbService) {}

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

  async create(ctx: Ctx, dto: CreateRfiDto): Promise<RfiWithResponse> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    // Auto-numbering is best-effort; retry a few times on a unique collision
    // (each attempt is a fresh transaction, since a 23505 aborts the current one).
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (dto.drawingId) {
            const ok = (await client.query('select 1 from drawings where id = $1 and project_id = $2', [dto.drawingId, dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('drawingId not found on this project');
          }
          if (dto.mediaAssetId) {
            const ok = (await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
          }
          if (dto.assigneeId && !(await this.isProjectMember(client, dto.projectId, dto.assigneeId))) {
            throw new BadRequestException('Assignee is not a member of this project');
          }

          // Next number from the highest existing RFI-NNN suffix (+1).
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                   from rfis where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `RFI-${String(maxSeq + 1).padStart(3, '0')}`;

          const created = (
            await client.query(
              `insert into rfis (org_id, project_id, number, subject, question, drawing_id, assignee_id, priority, due_date, media_asset_id, raised_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, coalesce($7,'medium'), $8, $9, current_user_id())
               returning ${COLS}`,
              [dto.projectId, number, dto.subject, dto.question, dto.drawingId ?? null, dto.assigneeId ?? null,
               dto.priority ?? null, dto.dueDate ?? null, dto.mediaAssetId ?? null],
            )
          ).rows[0] as Rfi;
          // Return the same shape as get/list — with the computed response state.
          return withResponse(created, now);
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue; // number raced — retry
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an RFI number — please retry');
  }

  async list(ctx: Ctx, projectId: string): Promise<RfiWithResponse[]> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${COLS} from rfis where project_id = $1 order by created_at desc`, [projectId])
        .then((r) => (r.rows as Rfi[]).map((x) => withResponse(x, now))),
    );
  }

  async get(ctx: Ctx, id: string): Promise<RfiWithResponse> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from rfis where id = $1`, [id]).then((x) => x.rows[0] as Rfi | undefined),
    );
    if (!r) throw new NotFoundException('RFI not found');
    return withResponse(r, now);
  }

  /**
   * The actionable RFI worklist: open RFIs with a due date that are overdue or
   * due soon, most-urgent-first. Scoped to the projects the caller can see (org
   * RLS + project access); `projectId` narrows to one project, `scope=mine` to
   * the RFIs assigned to the caller. The ranking lives in a pure util.
   */
  async responseDue(
    ctx: Ctx,
    opts: { projectId?: string; scope?: string } = {},
  ): Promise<RfiWorklistItem[]> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where: string[] = [`status = 'open'`, `due_date is not null`];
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
          `select id, number, subject, project_id, priority, assignee_id, status, due_date, answered_at
             from rfis where ${where.join(' and ')}`,
          params,
        )
      ).rows as RfiWorklistRow[];
      return buildRfiResponseWorklist(rows, now);
    });
  }

  /** Answer an open RFI (requires rfi:answer). */
  async answer(ctx: Ctx, id: string, dto: AnswerRfiDto, expectedVersion: number): Promise<RfiWithResponse> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from rfis where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('RFI not found');
      if (cur.version !== expectedVersion) throw new ConflictException('RFI changed — refetch and retry');
      if (cur.status !== 'open') throw new BadRequestException('Only open RFIs can be answered');
      const updated = (
        await client.query(
          `update rfis set status = 'answered', answer = $2, answered_by = current_user_id(), answered_at = now(),
             version = version + 1 where id = $1 and version = $3 returning ${COLS}`,
          [id, dto.answer, expectedVersion],
        )
      ).rows[0] as Rfi | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return withResponse(updated, now);
    });
  }

  /** Close / reopen / reassign (requires rfi:update). */
  async update(ctx: Ctx, id: string, dto: UpdateRfiDto, expectedVersion: number): Promise<RfiWithResponse> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    const now = new Date().toISOString();
    const current = await this.get(ctx, id);
    if (current.version !== expectedVersion) throw new ConflictException('RFI changed — refetch and retry');

    const target = dto.status && dto.status !== current.status ? dto.status : null;
    if (target === 'closed' && current.status === 'closed') throw new BadRequestException('Already closed');
    if (target === 'open' && current.status === 'open') throw new BadRequestException('Already open');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (dto.assigneeId && dto.assigneeId !== current.assignee_id) {
        if (!(await this.isProjectMember(client, current.project_id, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this project');
        }
      }
      const updated = (
        await client.query(
          `update rfis set
             status = coalesce($2, status),
             priority = coalesce($3, priority),
             assignee_id = case when $4::boolean then $5 else assignee_id end,
             closed_by = case when $2 = 'closed' then current_user_id() else closed_by end,
             closed_at = case when $2 = 'closed' then now() else closed_at end,
             version = version + 1
           where id = $1 and version = $6 returning ${COLS}`,
          [id, target, dto.priority ?? null, dto.assigneeId !== undefined, dto.assigneeId ?? null, expectedVersion],
        )
      ).rows[0] as Rfi | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return withResponse(updated, now);
    });
  }
}
