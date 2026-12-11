import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import {
  AddActionItemDto,
  CreateMeetingDto,
  SetActionStatusDto,
  UpdateActionItemDto,
  UpdateMeetingDto,
} from './dto/meetings.dto';
import { meetingActionAnalytics, type MeetingActionAnalytics, type MeetingActionRow } from './meetings.util';

export interface Meeting {
  id: string;
  project_id: string;
  code: string;
  title: string;
  meeting_date: string;
  location: string | null;
  status: string;
  agenda: string | null;
  attendees: string | null;
  issued_at: string | null;
  issued_by: string | null;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface ActionItem {
  id: string;
  meeting_id: string;
  seq: number;
  description: string;
  assignee: string | null;
  due_date: string | null;
  status: string;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
}

const M_COLS = `id, project_id, code, title, meeting_date, location, status, agenda, attendees,
  issued_at, issued_by, created_by, version, created_at`;
const A_COLS = `id, meeting_id, seq, description, assignee, due_date, status, closed_at, closed_by, created_at`;

/** Statuses that count as closed — they carry a closed_at/by. */
const TERMINAL = new Set(['done', 'cancelled']);

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class MeetingsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  async create(ctx: Ctx, dto: CreateMeetingDto): Promise<Meeting> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if ((await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length === 0) {
            throw new BadRequestException('Project not found in this organization');
          }
          const seq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m from meetings`,
              )).rows[0] as { m: number }
            ).m,
          );
          const code = `MOM-${String(seq + 1).padStart(3, '0')}`;
          const row = (
            await client.query(
              `insert into meetings (org_id, project_id, code, title, meeting_date, location, agenda, attendees, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id()) returning ${M_COLS}`,
              [dto.projectId, code, dto.title, dto.meetingDate, dto.location ?? null, dto.agenda ?? null, dto.attendees ?? null],
            )
          ).rows[0] as Meeting;
          await this.audit(client, 'meeting.create', row.id);
          return row;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a meeting code — please retry');
  }

  async list(ctx: Ctx, filter: { projectId?: string; status?: string }): Promise<Meeting[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.projectId) { params.push(filter.projectId); where.push(`project_id = $${params.length}`); }
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${M_COLS} from meetings ${clause} order by meeting_date desc, code desc`, params)
        .then((r) => r.rows as Meeting[]);
    });
  }

  /**
   * Action-item tracking across a project's meetings (or the whole org when no
   * projectId): open / done / overdue counts, a completion rate, and the open
   * load per assignee. Joins action items to their meeting for scoping.
   */
  async actionAnalytics(ctx: Ctx, projectId?: string): Promise<MeetingActionAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ai.status, to_char(ai.due_date, 'YYYY-MM-DD') as due_date, ai.assignee
             from meeting_action_items ai
             join meetings m on m.id = ai.meeting_id
            ${projectId ? 'where m.project_id = $1' : ''}`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as MeetingActionRow[]),
    );
    return meetingActionAnalytics(rows, new Date().toISOString());
  }

  async get(ctx: Ctx, id: string): Promise<{ meeting: Meeting; actionItems: ActionItem[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const meeting = (await client.query(`select ${M_COLS} from meetings where id = $1`, [id])).rows[0] as
        | Meeting
        | undefined;
      if (!meeting) return undefined;
      const actionItems = (
        await client.query(`select ${A_COLS} from meeting_action_items where meeting_id = $1 order by seq`, [id])
      ).rows as ActionItem[];
      return { meeting, actionItems };
    });
    if (!res) throw new NotFoundException('Meeting not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdateMeetingDto, expectedVersion: number): Promise<Meeting> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('Meeting changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Only draft minutes can be edited');
      const updated = (
        await client.query(
          `update meetings set
             title = coalesce($2, title),
             meeting_date = coalesce($3, meeting_date),
             location = coalesce($4, location),
             agenda = coalesce($5, agenda),
             attendees = coalesce($6, attendees),
             version = version + 1
           where id = $1 and version = $7 returning ${M_COLS}`,
          [id, dto.title ?? null, dto.meetingDate ?? null, dto.location ?? null, dto.agenda ?? null, dto.attendees ?? null, expectedVersion],
        )
      ).rows[0] as Meeting | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  // ---- State machine -----------------------------------------------------

  async issue(ctx: Ctx, id: string, v: number): Promise<Meeting> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== v) throw new ConflictException('Meeting changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException(`Cannot issue ${cur.status} minutes`);
      const updated = (
        await client.query(
          `update meetings set status = 'issued', issued_at = now(), issued_by = current_user_id(),
             version = version + 1 where id = $1 and version = $2 returning ${M_COLS}`,
          [id, v],
        )
      ).rows[0] as Meeting;
      await this.audit(client, 'meeting.issue', id);
      return updated;
    });
  }

  async reopen(ctx: Ctx, id: string, v: number): Promise<Meeting> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== v) throw new ConflictException('Meeting changed — refetch and retry');
      if (cur.status !== 'issued') throw new BadRequestException('Only issued minutes can be reopened to draft');
      const updated = (
        await client.query(
          `update meetings set status = 'draft', issued_at = null, issued_by = null,
             version = version + 1 where id = $1 and version = $2 returning ${M_COLS}`,
          [id, v],
        )
      ).rows[0] as Meeting;
      await this.audit(client, 'meeting.reopen', id);
      return updated;
    });
  }

  // ---- Action items ------------------------------------------------------

  /** Content of the action-item list is only editable while the minutes are a draft. */
  async addActionItem(ctx: Ctx, meetingId: string, dto: AddActionItemDto): Promise<ActionItem> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const cur = await this.lock(client, meetingId);
          if (cur.status !== 'draft') throw new BadRequestException('Action items can only be added while minutes are a draft');
          const seq = Number(
            (
              (await client.query('select coalesce(max(seq), 0) as m from meeting_action_items where meeting_id = $1', [meetingId]))
                .rows[0] as { m: number }
            ).m,
          ) + 1;
          const item = (
            await client.query(
              `insert into meeting_action_items (org_id, meeting_id, seq, description, assignee, due_date)
               values (current_org_id(), $1, $2, $3, $4, $5) returning ${A_COLS}`,
              [meetingId, seq, dto.description, dto.assignee ?? null, dto.dueDate ?? null],
            )
          ).rows[0] as ActionItem;
          await this.audit(client, 'meeting.action.add', meetingId);
          return item;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not add the action item — please retry');
  }

  async updateActionItem(ctx: Ctx, meetingId: string, itemId: string, dto: UpdateActionItemDto): Promise<ActionItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, meetingId);
      if (cur.status !== 'draft') throw new BadRequestException('Action items can only be edited while minutes are a draft');
      const updated = (
        await client.query(
          `update meeting_action_items set
             description = coalesce($3, description),
             assignee = coalesce($4, assignee),
             due_date = coalesce($5, due_date)
           where id = $1 and meeting_id = $2 returning ${A_COLS}`,
          [itemId, meetingId, dto.description ?? null, dto.assignee ?? null, dto.dueDate ?? null],
        )
      ).rows[0] as ActionItem | undefined;
      if (!updated) throw new NotFoundException('Action item not found in this meeting');
      await this.audit(client, 'meeting.action.update', meetingId);
      return updated;
    });
  }

  async removeActionItem(ctx: Ctx, meetingId: string, itemId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, meetingId);
      if (cur.status !== 'draft') throw new BadRequestException('Action items can only be removed while minutes are a draft');
      const del = await client.query('delete from meeting_action_items where id = $1 and meeting_id = $2', [itemId, meetingId]);
      if (del.rowCount === 0) throw new NotFoundException('Action item not found in this meeting');
      await this.audit(client, 'meeting.action.remove', meetingId);
    });
  }

  /**
   * Move an action item along its lifecycle. Unlike the item's *content*, status
   * can change whether the minutes are draft or issued — that is how the team
   * tracks follow-up after the meeting. Terminal states stamp closed_at/by;
   * re-opening clears them.
   */
  async setActionStatus(ctx: Ctx, meetingId: string, itemId: string, dto: SetActionStatusDto): Promise<ActionItem> {
    const orgId = this.requireOrg(ctx);
    const terminal = TERMINAL.has(dto.status);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      // The meeting must exist and belong to this tenant; no draft requirement.
      await this.lock(client, meetingId);
      const updated = (
        await client.query(
          `update meeting_action_items set
             status = $3,
             closed_at = case when $4 then now() else null end,
             closed_by = case when $4 then current_user_id() else null end
           where id = $1 and meeting_id = $2 returning ${A_COLS}`,
          [itemId, meetingId, dto.status, terminal],
        )
      ).rows[0] as ActionItem | undefined;
      if (!updated) throw new NotFoundException('Action item not found in this meeting');
      await this.audit(client, `meeting.action.${dto.status}`, meetingId);
      return updated;
    });
  }

  private async lock(client: PoolClient, id: string): Promise<Meeting> {
    const row = (await client.query(`select ${M_COLS} from meetings where id = $1 for update`, [id]))
      .rows[0] as Meeting | undefined;
    if (!row) throw new NotFoundException('Meeting not found');
    return row;
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'meeting', $2)`,
      [action, resourceId],
    );
  }
}
