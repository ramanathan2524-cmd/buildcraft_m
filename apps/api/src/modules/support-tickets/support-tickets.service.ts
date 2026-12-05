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
import { AddCommentDto, CreateTicketDto, UpdateTicketDto } from './dto/support-tickets.dto';
import {
  computeSla,
  requiresResolution,
  shouldStampFirstResponse,
  transitionError,
  visibleComments,
  type SlaStatus,
} from './support-tickets.util';

export interface Ticket {
  id: string;
  project_id: string | null;
  number: string;
  subject: string;
  body: string;
  category: string;
  priority: string;
  status: string;
  requester_id: string | null;
  assignee_id: string | null;
  resolution: string | null;
  first_response_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  version: number;
  created_at: string;
}

export type TicketWithSla = Ticket & { sla: SlaStatus };

export interface TicketComment {
  id: string;
  ticket_id: string;
  author_id: string | null;
  body: string;
  internal: boolean;
  created_at: string;
}

const COLS = `id, project_id, number, subject, body, category, priority, status, requester_id,
  assignee_id, resolution, first_response_at, resolved_by, resolved_at, closed_by, closed_at, version, created_at`;

/** Attach the computed SLA state (first-response + resolution timers) to a ticket. */
function withSla(ticket: Ticket, nowIso: string): TicketWithSla {
  return { ...ticket, sla: computeSla(ticket, nowIso) };
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface ListFilter {
  status?: string;
  assignee?: string; // uuid or 'me'
  requester?: string; // uuid or 'me'
}

@Injectable()
export class SupportTicketsService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isOrgMember(client: PoolClient, userId: string): Promise<boolean> {
    return (
      (await client.query(`select 1 from memberships where user_id = $1 and status = 'active' limit 1`, [userId])).rows
        .length > 0
    );
  }

  async create(ctx: Ctx, dto: CreateTicketDto): Promise<Ticket> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (dto.projectId) {
            const ok = (await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('projectId not found in this organization');
          }
          const maxSeq = Number(
            (
              (
                await client.query(
                  `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                     from support_tickets where org_id = current_org_id()`,
                )
              ).rows[0] as { m: number }
            ).m,
          );
          const number = `TKT-${String(maxSeq + 1).padStart(3, '0')}`;
          const ticket = (
            await client.query(
              `insert into support_tickets
                 (org_id, project_id, number, subject, body, category, priority, requester_id)
               values (current_org_id(), $1, $2, $3, $4, coalesce($5,'question'), coalesce($6,'medium'), current_user_id())
               returning ${COLS}`,
              [dto.projectId ?? null, number, dto.subject, dto.body, dto.category ?? null, dto.priority ?? null],
            )
          ).rows[0] as Ticket;
          await this.audit(client, 'ticket.create', ticket.id);
          return ticket;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a ticket number — please retry');
  }

  async list(ctx: Ctx, filter: ListFilter): Promise<TicketWithSla[]> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.status) {
        params.push(filter.status);
        where.push(`status = $${params.length}`);
      }
      if (filter.assignee) {
        params.push(filter.assignee === 'me' ? ctx.userId : filter.assignee);
        where.push(`assignee_id = $${params.length}`);
      }
      if (filter.requester) {
        params.push(filter.requester === 'me' ? ctx.userId : filter.requester);
        where.push(`requester_id = $${params.length}`);
      }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${COLS} from support_tickets ${clause} order by created_at desc`, params)
        .then((r) => (r.rows as Ticket[]).map((t) => withSla(t, now)));
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ ticket: TicketWithSla; comments: TicketComment[] }> {
    const orgId = this.requireOrg(ctx);
    const canSeeInternal = await this.permissions.has({ orgId, userId: ctx.userId }, 'ticket:manage');
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const ticket = (await client.query(`select ${COLS} from support_tickets where id = $1`, [id])).rows[0] as
        | Ticket
        | undefined;
      if (!ticket) throw new NotFoundException('Ticket not found');
      const all = (
        await client.query(
          `select id, ticket_id, author_id, body, internal, created_at
             from support_ticket_comments where ticket_id = $1 order by created_at`,
          [id],
        )
      ).rows as TicketComment[];
      return { ticket: withSla(ticket, now), comments: visibleComments(all, canSeeInternal) };
    });
  }

  /** Triage: agents (ticket:manage) edit fields, reassign and drive the status. */
  async update(ctx: Ctx, id: string, dto: UpdateTicketDto, expectedVersion: number): Promise<Ticket> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (
        await client.query(`select ${COLS} from support_tickets where id = $1 for update`, [id])
      ).rows[0] as Ticket | undefined;
      if (!current) throw new NotFoundException('Ticket not found');
      if (current.version !== expectedVersion) throw new ConflictException('Ticket changed — refetch and retry');

      const target = dto.status && dto.status !== current.status ? dto.status : null;
      if (target) {
        const err = transitionError(current.status, target);
        if (err) throw new BadRequestException(err);
        if (requiresResolution(target) && !(dto.resolution ?? current.resolution)) {
          throw new BadRequestException('A resolution note is required to resolve a ticket');
        }
      }
      if (dto.assigneeId !== undefined && dto.assigneeId && dto.assigneeId !== current.assignee_id) {
        if (!(await this.isOrgMember(client, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this organization');
        }
      }

      const updated = (
        await client.query(
          `update support_tickets set
             subject = coalesce($2, subject),
             category = coalesce($3, category),
             priority = coalesce($4, priority),
             status = coalesce($5, status),
             assignee_id = case when $6::boolean then $7 else assignee_id end,
             resolution = coalesce($8, resolution),
             resolved_by = case when $5 = 'resolved' then current_user_id() else resolved_by end,
             resolved_at = case when $5 = 'resolved' then now() else resolved_at end,
             closed_by = case when $5 = 'closed' then current_user_id() else closed_by end,
             closed_at = case when $5 = 'closed' then now() else closed_at end,
             version = version + 1
           where id = $1 and version = $9 returning ${COLS}`,
          [
            id, dto.subject ?? null, dto.category ?? null, dto.priority ?? null, target,
            dto.assigneeId !== undefined, dto.assigneeId ?? null, dto.resolution ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Ticket | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, target ? `ticket.${target}` : 'ticket.update', id);
      return updated;
    });
  }

  async addComment(ctx: Ctx, id: string, dto: AddCommentDto): Promise<TicketComment> {
    const orgId = this.requireOrg(ctx);
    const internal = dto.internal === true;
    if (internal) {
      const canManage = await this.permissions.has({ orgId, userId: ctx.userId }, 'ticket:manage');
      if (!canManage) throw new ForbiddenException('ticket:manage is required to post an internal note');
    }
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const ticket = (
        await client.query(`select id, requester_id, first_response_at from support_tickets where id = $1 for update`, [id])
      ).rows[0] as { id: string; requester_id: string | null; first_response_at: string | null } | undefined;
      if (!ticket) throw new NotFoundException('Ticket not found');

      const comment = (
        await client.query(
          `insert into support_ticket_comments (org_id, ticket_id, author_id, body, internal)
             values (current_org_id(), $1, current_user_id(), $2, $3)
           returning id, ticket_id, author_id, body, internal, created_at`,
          [id, dto.body, internal],
        )
      ).rows[0] as TicketComment;

      // A public reply from an agent stamps the first-response time once (SLA).
      if (!internal && shouldStampFirstResponse(ctx.userId, ticket.requester_id, ticket.first_response_at)) {
        await client.query(`update support_tickets set first_response_at = now() where id = $1`, [id]);
      }
      await this.audit(client, internal ? 'ticket.note' : 'ticket.comment', id);
      return comment;
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'support_ticket', $2)`,
      [action, resourceId],
    );
  }
}
