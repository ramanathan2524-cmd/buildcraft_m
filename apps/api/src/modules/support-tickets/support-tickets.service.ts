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
import { AddCommentDto, CreateTicketDto, UpdateSlaSettingsDto, UpdateTicketDto } from './dto/support-tickets.dto';
import {
  buildSlaWatchlist,
  computeSla,
  DEFAULT_SLA_POLICY,
  escalationHoursFromRow,
  requiresResolution,
  shouldStampFirstResponse,
  slaPolicyFromRow,
  summarizeTicketAnalytics,
  transitionError,
  visibleComments,
  type SlaPolicy,
  type SlaSettingsRow,
  type SlaStatus,
  type SlaWatchlist,
  type TicketAnalytics,
  type TicketStatRow,
  type WatchlistTicket,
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
  waiting_ms: number | string;
  waiting_since: string | null;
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
  assignee_id, resolution, first_response_at, resolved_by, resolved_at, closed_by, closed_at,
  waiting_ms, waiting_since, version, created_at`;

const SLA_COLS = `urgent_response_hours, urgent_resolution_hours, high_response_hours, high_resolution_hours,
  medium_response_hours, medium_resolution_hours, low_response_hours, low_resolution_hours, escalation_hours`;

/** Attach the computed SLA state (first-response + resolution timers) to a ticket. */
function withSla(ticket: Ticket, nowIso: string, policy: SlaPolicy): TicketWithSla {
  return { ...ticket, sla: computeSla(ticket, nowIso, policy) };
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

  private async loadSlaRow(client: PoolClient): Promise<(SlaSettingsRow & { escalation_hours: number | string | null }) | undefined> {
    return (await client.query(`select ${SLA_COLS} from sla_settings limit 1`)).rows[0] as
      | (SlaSettingsRow & { escalation_hours: number | string | null })
      | undefined;
  }

  private async loadSlaPolicy(client: PoolClient): Promise<SlaPolicy> {
    return slaPolicyFromRow(await this.loadSlaRow(client));
  }

  private async isOrgMember(client: PoolClient, userId: string): Promise<boolean> {
    return (
      (await client.query(`select 1 from memberships where user_id = $1 and status = 'active' limit 1`, [userId])).rows
        .length > 0
    );
  }

  async create(ctx: Ctx, dto: CreateTicketDto): Promise<TicketWithSla> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const policy = await this.loadSlaPolicy(client);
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
          return withSla(ticket, now, policy);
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
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const policy = await this.loadSlaPolicy(client);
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
        .then((r) => (r.rows as Ticket[]).map((t) => withSla(t, now, policy)));
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ ticket: TicketWithSla; comments: TicketComment[] }> {
    const orgId = this.requireOrg(ctx);
    const canSeeInternal = await this.permissions.has({ orgId, userId: ctx.userId }, 'ticket:manage');
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const policy = await this.loadSlaPolicy(client);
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
      return { ticket: withSla(ticket, now, policy), comments: visibleComments(all, canSeeInternal) };
    });
  }

  /**
   * Help-desk analytics across the org's tickets: status/priority/category
   * breakdowns, open backlog + unanswered, SLA breach counts/rates (judged
   * against the org's effective policy) and mean first-response / resolution
   * times. Read-only; the maths lives in a pure util.
   */
  async analytics(ctx: Ctx): Promise<TicketAnalytics> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const policy = await this.loadSlaPolicy(client);
      const rows = (
        await client.query(
          `select priority, category, status, created_at, first_response_at, resolved_at, closed_at,
                  waiting_ms, waiting_since
             from support_tickets`,
        )
      ).rows as TicketStatRow[];
      return summarizeTicketAnalytics(rows, now, policy);
    });
  }

  /**
   * The at-risk queue: still-actionable tickets that are due-soon, breached or
   * escalating on their first-response or resolution SLA, worst-first. The same
   * escalation grace that drives SLA alert fan-out classifies the queue, so what
   * an agent sees here lines up with what gets escalated. Read-only; the ranking
   * lives in a pure util.
   */
  async watchlist(ctx: Ctx): Promise<SlaWatchlist> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = await this.loadSlaRow(client);
      const policy = slaPolicyFromRow(row);
      const escalationHours = escalationHoursFromRow(row?.escalation_hours);
      const rows = (
        await client.query(
          `select id, number, subject, priority, status, assignee_id, created_at,
                  first_response_at, resolved_at, closed_at, waiting_ms, waiting_since
             from support_tickets
            where status in ('open', 'in_progress', 'waiting')`,
        )
      ).rows as WatchlistTicket[];
      return buildSlaWatchlist(rows, now, policy, escalationHours);
    });
  }

  // ── SLA policy ────────────────────────────────────────────────────────────

  /** The org's effective SLA policy — its stored row, falling back to the code defaults per field. */
  async getSlaSettings(ctx: Ctx): Promise<{ policy: SlaPolicy; defaults: SlaPolicy; escalationHours: number | null }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = await this.loadSlaRow(client);
      return {
        policy: slaPolicyFromRow(row),
        defaults: {
          urgent: { ...DEFAULT_SLA_POLICY.urgent }, high: { ...DEFAULT_SLA_POLICY.high },
          medium: { ...DEFAULT_SLA_POLICY.medium }, low: { ...DEFAULT_SLA_POLICY.low },
        },
        escalationHours: escalationHoursFromRow(row?.escalation_hours),
      };
    });
  }

  async updateSlaSettings(ctx: Ctx, dto: UpdateSlaSettingsDto): Promise<SlaPolicy> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const curRow = await this.loadSlaRow(client);
      const cur = slaPolicyFromRow(curRow);
      // Escalation grace: unspecified keeps the current value; 0 disables (NULL).
      const curEscalation = escalationHoursFromRow(curRow?.escalation_hours);
      const nextEscalation =
        dto.escalationHours === undefined ? curEscalation : dto.escalationHours === 0 ? null : dto.escalationHours;
      const next: SlaPolicy = {
        urgent: { responseHours: dto.urgentResponseHours ?? cur.urgent.responseHours, resolutionHours: dto.urgentResolutionHours ?? cur.urgent.resolutionHours },
        high: { responseHours: dto.highResponseHours ?? cur.high.responseHours, resolutionHours: dto.highResolutionHours ?? cur.high.resolutionHours },
        medium: { responseHours: dto.mediumResponseHours ?? cur.medium.responseHours, resolutionHours: dto.mediumResolutionHours ?? cur.medium.resolutionHours },
        low: { responseHours: dto.lowResponseHours ?? cur.low.responseHours, resolutionHours: dto.lowResolutionHours ?? cur.low.resolutionHours },
      };
      await client.query(
        `insert into sla_settings (org_id,
           urgent_response_hours, urgent_resolution_hours, high_response_hours, high_resolution_hours,
           medium_response_hours, medium_resolution_hours, low_response_hours, low_resolution_hours,
           escalation_hours, updated_by)
         values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, current_user_id())
         on conflict (org_id) do update set
           urgent_response_hours = excluded.urgent_response_hours,
           urgent_resolution_hours = excluded.urgent_resolution_hours,
           high_response_hours = excluded.high_response_hours,
           high_resolution_hours = excluded.high_resolution_hours,
           medium_response_hours = excluded.medium_response_hours,
           medium_resolution_hours = excluded.medium_resolution_hours,
           low_response_hours = excluded.low_response_hours,
           low_resolution_hours = excluded.low_resolution_hours,
           escalation_hours = excluded.escalation_hours,
           updated_by = current_user_id(),
           version = sla_settings.version + 1`,
        [
          next.urgent.responseHours, next.urgent.resolutionHours, next.high.responseHours, next.high.resolutionHours,
          next.medium.responseHours, next.medium.resolutionHours, next.low.responseHours, next.low.resolutionHours,
          nextEscalation,
        ],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'ticket.sla_configure', 'support_ticket', null, $1::jsonb)`,
        [JSON.stringify({ ...next, escalationHours: nextEscalation })],
      );
      return next;
    });
  }

  /** Triage: agents (ticket:manage) edit fields, reassign and drive the status. */
  async update(ctx: Ctx, id: string, dto: UpdateTicketDto, expectedVersion: number): Promise<TicketWithSla> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const policy = await this.loadSlaPolicy(client);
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
             -- SLA pause bookkeeping: stamp waiting_since on entering waiting,
             -- and on leaving it bank the just-ended segment into waiting_ms.
             -- (The right-hand sides read the OLD row, so status/waiting_since
             -- here are the pre-update values.)
             waiting_since = case
               when $5 = 'waiting' then now()
               when $5 is not null and $5 <> 'waiting' then null
               else waiting_since end,
             waiting_ms = case
               when $5 is not null and $5 <> 'waiting' and status = 'waiting' and waiting_since is not null
                 then waiting_ms + (extract(epoch from (now() - waiting_since)) * 1000)::bigint
               else waiting_ms end,
             version = version + 1
           where id = $1 and version = $9 returning ${COLS}, now() as evaluated_at`,
          [
            id, dto.subject ?? null, dto.category ?? null, dto.priority ?? null, target,
            dto.assigneeId !== undefined, dto.assigneeId ?? null, dto.resolution ?? null, expectedVersion,
          ],
        )
      ).rows[0] as (Ticket & { evaluated_at: string }) | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, target ? `ticket.${target}` : 'ticket.update', id);
      // Evaluate the live segment on the same clock that stamps waiting_since.
      const { evaluated_at, ...ticket } = updated;
      return withSla(ticket, evaluated_at, policy);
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
