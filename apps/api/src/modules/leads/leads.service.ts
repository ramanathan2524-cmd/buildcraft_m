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
import { AddActivityDto, ConvertLeadDto, CreateLeadDto, SetFollowUpDto, UpdateLeadDto } from './dto/leads.dto';
import {
  canConvertFrom,
  type FollowUpState,
  followUpError,
  followUpState,
  type LeadAnalytics,
  type LeadStatRow,
  stageTransitionError,
  summarizeLeadAnalytics,
} from './leads.util';

export interface Lead {
  id: string;
  number: string;
  title: string;
  company: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  source: string;
  stage: string;
  estimated_value: string;
  currency: string;
  owner_id: string | null;
  expected_close_date: string | null;
  notes: string | null;
  lost_reason: string | null;
  converted_project_id: string | null;
  next_follow_up_at: string | null;
  version: number;
  created_at: string;
}

export interface LeadActivity {
  id: string;
  lead_id: string;
  kind: string;
  body: string;
  occurred_at: string;
  author_id: string | null;
}

export interface PipelineStage {
  stage: string;
  count: number;
  value: number;
  weighted: number;
}

const COLS = `id, number, title, company, contact_name, contact_email, contact_phone, source, stage,
  estimated_value, currency, owner_id, expected_close_date, notes, lost_reason, converted_project_id,
  next_follow_up_at, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class LeadsService {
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

  async create(ctx: Ctx, dto: CreateLeadDto): Promise<Lead> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (dto.ownerId && !(await this.isOrgMember(client, dto.ownerId))) {
            throw new BadRequestException('Owner is not a member of this organization');
          }
          const maxSeq = Number(
            (
              (
                await client.query(
                  `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                     from leads where org_id = current_org_id()`,
                )
              ).rows[0] as { m: number }
            ).m,
          );
          const number = `LEAD-${String(maxSeq + 1).padStart(3, '0')}`;
          const lead = (
            await client.query(
              `insert into leads
                 (org_id, number, title, company, contact_name, contact_email, contact_phone, source,
                  estimated_value, currency, owner_id, expected_close_date, notes, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6, coalesce($7,'other'),
                       coalesce($8,0), coalesce($9,'INR'), $10, $11, $12, current_user_id())
               returning ${COLS}`,
              [
                number, dto.title, dto.company ?? null, dto.contactName ?? null, dto.contactEmail ?? null,
                dto.contactPhone ?? null, dto.source ?? null, dto.estimatedValue ?? null, dto.currency ?? null,
                dto.ownerId ?? null, dto.expectedCloseDate ?? null, dto.notes ?? null,
              ],
            )
          ).rows[0] as Lead;
          await this.audit(client, 'lead.create', lead.id);
          return lead;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a lead number — please retry');
  }

  async list(ctx: Ctx, filter: { stage?: string; owner?: string }): Promise<Lead[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.stage) {
        params.push(filter.stage);
        where.push(`stage = $${params.length}`);
      }
      if (filter.owner) {
        params.push(filter.owner === 'me' ? ctx.userId : filter.owner);
        where.push(`owner_id = $${params.length}`);
      }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client.query(`select ${COLS} from leads ${clause} order by created_at desc`, params).then((r) => r.rows as Lead[]);
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ lead: Lead; activities: LeadActivity[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const lead = (await client.query(`select ${COLS} from leads where id = $1`, [id])).rows[0] as Lead | undefined;
      if (!lead) throw new NotFoundException('Lead not found');
      const activities = (
        await client.query(
          `select id, lead_id, kind, body, occurred_at, author_id
             from lead_activities where lead_id = $1 order by occurred_at desc`,
          [id],
        )
      ).rows as LeadActivity[];
      return { lead, activities };
    });
  }

  async update(ctx: Ctx, id: string, dto: UpdateLeadDto, expectedVersion: number): Promise<Lead> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (await client.query(`select ${COLS} from leads where id = $1 for update`, [id])).rows[0] as
        | Lead
        | undefined;
      if (!current) throw new NotFoundException('Lead not found');
      if (current.version !== expectedVersion) throw new ConflictException('Lead changed — refetch and retry');

      const target = dto.stage && dto.stage !== current.stage ? dto.stage : null;
      if (target) {
        const err = stageTransitionError(current.stage, target);
        if (err) throw new BadRequestException(err);
        if (target === 'lost' && !(dto.lostReason ?? current.lost_reason)) {
          throw new BadRequestException('A reason is required to mark a lead lost');
        }
      }
      if (dto.ownerId !== undefined && dto.ownerId && dto.ownerId !== current.owner_id) {
        if (!(await this.isOrgMember(client, dto.ownerId))) {
          throw new BadRequestException('Owner is not a member of this organization');
        }
      }

      // Leaving 'lost' (reopen) clears the stale lost reason.
      const clearLost = current.stage === 'lost' && target && target !== 'lost';
      const updated = (
        await client.query(
          `update leads set
             title = coalesce($2, title),
             company = coalesce($3, company),
             contact_name = coalesce($4, contact_name),
             contact_email = coalesce($5, contact_email),
             contact_phone = coalesce($6, contact_phone),
             source = coalesce($7, source),
             stage = coalesce($8, stage),
             estimated_value = coalesce($9, estimated_value),
             currency = coalesce($10, currency),
             owner_id = case when $11::boolean then $12 else owner_id end,
             expected_close_date = coalesce($13, expected_close_date),
             notes = coalesce($14, notes),
             lost_reason = case when $15::boolean then null else coalesce($16, lost_reason) end,
             version = version + 1
           where id = $1 and version = $17 returning ${COLS}`,
          [
            id, dto.title ?? null, dto.company ?? null, dto.contactName ?? null, dto.contactEmail ?? null,
            dto.contactPhone ?? null, dto.source ?? null, target, dto.estimatedValue ?? null, dto.currency ?? null,
            dto.ownerId !== undefined, dto.ownerId ?? null, dto.expectedCloseDate ?? null, dto.notes ?? null,
            clearLost, dto.lostReason ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Lead | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, target ? `lead.${target}` : 'lead.update', id);
      return updated;
    });
  }

  async addActivity(ctx: Ctx, id: string, dto: AddActivityDto): Promise<LeadActivity> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if ((await client.query(`select 1 from leads where id = $1`, [id])).rows.length === 0) {
        throw new NotFoundException('Lead not found');
      }
      const activity = (
        await client.query(
          `insert into lead_activities (org_id, lead_id, kind, body, occurred_at, author_id)
             values (current_org_id(), $1, coalesce($2,'note'), $3, coalesce($4, now()), current_user_id())
           returning id, lead_id, kind, body, occurred_at, author_id`,
          [id, dto.kind ?? null, dto.body, dto.occurredAt ?? null],
        )
      ).rows[0] as LeadActivity;
      await this.audit(client, 'lead.activity', id);
      return activity;
    });
  }

  /**
   * Win a lead by turning it into a real project — atomic: the project is
   * created and the lead flipped to won pointing at it, in one transaction.
   * Gated by project:create in addition to lead:manage (segregated: converting
   * a lead is a project-creating act).
   */
  async convert(ctx: Ctx, id: string, dto: ConvertLeadDto, expectedVersion?: number): Promise<{ lead: Lead; projectId: string }> {
    const orgId = this.requireOrg(ctx);
    if (!(await this.permissions.has({ orgId, userId: ctx.userId }, 'project:create'))) {
      throw new ForbiddenException('project:create is required to convert a lead');
    }
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const lead = (await client.query(`select ${COLS} from leads where id = $1 for update`, [id])).rows[0] as
        | Lead
        | undefined;
      if (!lead) throw new NotFoundException('Lead not found');
      if (expectedVersion !== undefined && !Number.isNaN(expectedVersion) && lead.version !== expectedVersion) {
        throw new ConflictException('Lead changed — refetch and retry');
      }
      if (!canConvertFrom(lead.stage)) {
        throw new BadRequestException(`A ${lead.stage} lead cannot be converted`);
      }

      const project = (
        await client.query(
          `insert into projects (org_id, name, type, created_by)
             values (current_org_id(), $1, coalesce($2,'residential'), current_user_id())
           returning id, name, type, status, address, created_at`,
          [dto.name ?? lead.title, dto.type ?? null],
        )
      ).rows[0] as { id: string };

      const updated = (
        await client.query(
          `update leads set stage = 'won', converted_project_id = $2, version = version + 1
             where id = $1 returning ${COLS}`,
          [id, project.id],
        )
      ).rows[0] as Lead;

      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'project.create', 'project', $1, $2)`,
        [project.id, JSON.stringify(project)],
      );
      await this.audit(client, 'lead.won', id);
      return { lead: updated, projectId: project.id };
    });
  }

  async pipeline(ctx: Ctx): Promise<{ stages: PipelineStage[]; totalValue: number; totalWeighted: number }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `select stage,
                  count(*)::int as count,
                  coalesce(sum(estimated_value), 0) as value,
                  coalesce(sum(estimated_value * case stage
                    when 'new' then 0.1 when 'qualified' then 0.3 when 'proposal' then 0.6
                    when 'won' then 1 else 0 end), 0) as weighted
             from leads group by stage`,
        )
      ).rows as { stage: string; count: number; value: string; weighted: string }[];

      const stages: PipelineStage[] = rows.map((r) => ({
        stage: r.stage,
        count: r.count,
        value: Math.round(Number(r.value) * 100) / 100,
        weighted: Math.round(Number(r.weighted) * 100) / 100,
      }));
      const totalValue = Math.round(stages.reduce((s, r) => s + r.value, 0) * 100) / 100;
      const totalWeighted = Math.round(stages.reduce((s, r) => s + r.weighted, 0) * 100) / 100;
      return { stages, totalValue, totalWeighted };
    });
  }

  /**
   * Schedule (or clear) a lead's next follow-up. Allowed only while the lead is
   * open (new/qualified/proposal) — a won/lost lead is closed. If-Match guarded.
   * Omitting the instant clears the reminder.
   */
  async setFollowUp(ctx: Ctx, id: string, dto: SetFollowUpDto, expectedVersion: number): Promise<Lead> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (await client.query(`select ${COLS} from leads where id = $1 for update`, [id])).rows[0] as
        | Lead
        | undefined;
      if (!current) throw new NotFoundException('Lead not found');
      if (current.version !== expectedVersion) throw new ConflictException('Lead changed — refetch and retry');
      const err = followUpError(current.stage);
      if (err) throw new BadRequestException(err);
      const updated = (
        await client.query(
          `update leads set next_follow_up_at = $2, version = version + 1 where id = $1 returning ${COLS}`,
          [id, dto.nextFollowUpAt ?? null],
        )
      ).rows[0] as Lead;
      await this.audit(client, dto.nextFollowUpAt ? 'lead.followup.set' : 'lead.followup.clear', id);
      return updated;
    });
  }

  /**
   * The follow-up worklist: open leads carrying a reminder, ordered by due time.
   * `scope` 'due' keeps only those due or overdue (by the server's day); 'mine'
   * keeps only leads the caller owns. Each lead is tagged with its follow-up
   * state (overdue / due / upcoming).
   */
  async followUps(ctx: Ctx, opts: { scope?: string }): Promise<{ lead: Lead; state: FollowUpState }[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where = [`next_follow_up_at is not null`, `stage in ('new','qualified','proposal')`];
      if (opts.scope === 'mine') where.push(`owner_id = current_user_id()`);
      const rows = (
        await client.query(
          `select ${COLS} from leads where ${where.join(' and ')} order by next_follow_up_at asc`,
        )
      ).rows as Lead[];
      const now = new Date().toISOString();
      const tagged = rows.map((lead) => ({ lead, state: followUpState(lead.next_follow_up_at, now) }));
      return opts.scope === 'due' ? tagged.filter((t) => t.state === 'due' || t.state === 'overdue') : tagged;
    });
  }

  /**
   * Win/loss analytics across the org's leads — a read model complementing the
   * (stage-centric) pipeline: win rate, money won/lost/open, a per-source
   * breakdown and the lost-reason tally. Read-only. RLS scopes the rows to the
   * caller's org; the maths lives in a pure util.
   */
  async analytics(ctx: Ctx): Promise<LeadAnalytics> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (await client.query(`select stage, source, estimated_value, lost_reason from leads`))
        .rows as LeadStatRow[];
      return summarizeLeadAnalytics(rows);
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'lead', $2)`,
      [action, resourceId],
    );
  }
}
