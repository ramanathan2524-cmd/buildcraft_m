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
  CreateEstimateDto,
  DecideDto,
  EstimateItemInput,
  UpdateEstimateDto,
  UpdateItemDto,
} from './dto/estimates.dto';
import { estimateAnalytics, type EstimateAnalytics } from './estimates.util';

export interface Estimate {
  id: string;
  project_id: string;
  number: string;
  title: string;
  status: string;
  created_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
}

export interface EstimateItem {
  id: string;
  estimate_id: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
  sort_order: number;
}

const E_COLS = `id, project_id, number, title, status, created_by, approved_by, version, created_at`;
const I_COLS = `id, estimate_id, description, unit, quantity, rate, amount, sort_order`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

@Injectable()
export class EstimatesService {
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

  private async nextNumber(client: PoolClient, projectId: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from estimates where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `EST-${String(max + 1).padStart(4, '0')}`;
  }

  /** Load the estimate's status/version and reject if it isn't an editable draft. */
  private async requireDraft(client: PoolClient, estimateId: string): Promise<void> {
    const row = (await client.query(`select status from estimates where id = $1`, [estimateId])).rows[0] as { status: string } | undefined;
    if (!row) throw new NotFoundException('Estimate not found');
    if (row.status !== 'draft') throw new ConflictException('Only draft estimates can be edited');
  }

  private async insertItem(client: PoolClient, estimateId: string, it: EstimateItemInput, sort: number): Promise<EstimateItem> {
    const amount = round4(it.quantity * it.rate);
    return (
      await client.query(
        `insert into estimate_items (org_id, estimate_id, description, unit, quantity, rate, amount, sort_order)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7) returning ${I_COLS}`,
        [estimateId, it.description, it.unit ?? 'nos', it.quantity, it.rate, amount, sort],
      )
    ).rows[0] as EstimateItem;
  }

  async createEstimate(ctx: Ctx, dto: CreateEstimateDto): Promise<{ estimate: Estimate; items: EstimateItem[]; total: string }> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          const number = await this.nextNumber(client, dto.projectId);
          const estimate = (
            await client.query(
              `insert into estimates (org_id, project_id, number, title, created_by)
                 values (current_org_id(), $1, $2, $3, current_user_id()) returning ${E_COLS}`,
              [dto.projectId, number, dto.title],
            )
          ).rows[0] as Estimate;
          const items: EstimateItem[] = [];
          let sort = 0;
          for (const it of dto.items ?? []) items.push(await this.insertItem(client, estimate.id, it, sort++));
          const total = items.reduce((s, i) => s + Number(i.amount), 0).toFixed(4);
          return { estimate, items, total };
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an estimate number — please retry');
  }

  async listEstimates(ctx: Ctx, projectId: string): Promise<(Estimate & { total: string })[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${E_COLS},
                  coalesce((select sum(amount) from estimate_items ei where ei.estimate_id = e.id), 0)::text as total
             from estimates e where project_id = $1 order by created_at desc`,
          [projectId],
        )
        .then((r) => r.rows as (Estimate & { total: string })[]),
    );
  }

  /** Project-wide budget rollup: status mix + approved/submitted/draft value buckets. */
  async analytics(ctx: Ctx, projectId: string): Promise<EstimateAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select status,
                  coalesce((select sum(amount) from estimate_items ei where ei.estimate_id = e.id), 0)::text as total
             from estimates e where project_id = $1`,
          [projectId],
        )
        .then((r) => r.rows as { status: string; total: string }[]),
    );
    return estimateAnalytics(rows);
  }

  async getEstimate(ctx: Ctx, id: string): Promise<{ estimate: Estimate; items: EstimateItem[]; total: string }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const estimate = (await client.query(`select ${E_COLS} from estimates where id = $1`, [id])).rows[0] as Estimate | undefined;
      if (!estimate) return undefined;
      const items = (await client.query(`select ${I_COLS} from estimate_items where estimate_id = $1 order by sort_order, created_at`, [id])).rows as EstimateItem[];
      const total = items.reduce((s, i) => s + Number(i.amount), 0).toFixed(4);
      return { estimate, items, total };
    });
    if (!res) throw new NotFoundException('Estimate not found');
    return res;
  }

  async updateEstimate(ctx: Ctx, id: string, dto: UpdateEstimateDto, expectedVersion: number): Promise<Estimate> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from estimates where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Estimate not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Estimate changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft estimates can be edited');
      const updated = (
        await client.query(
          `update estimates set title = coalesce($2, title), version = version + 1 where id = $1 and version = $3 returning ${E_COLS}`,
          [id, dto.title ?? null, expectedVersion],
        )
      ).rows[0] as Estimate | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async addItem(ctx: Ctx, estimateId: string, dto: EstimateItemInput): Promise<EstimateItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.requireDraft(client, estimateId);
      const sort = Number(
        ((await client.query(`select coalesce(max(sort_order), -1) + 1 as s from estimate_items where estimate_id = $1`, [estimateId])).rows[0] as { s: number }).s,
      );
      return this.insertItem(client, estimateId, dto, sort);
    });
  }

  async updateItem(ctx: Ctx, itemId: string, dto: UpdateItemDto): Promise<EstimateItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select estimate_id, quantity, rate from estimate_items where id = $1`, [itemId])).rows[0] as
        | { estimate_id: string; quantity: string; rate: string }
        | undefined;
      if (!cur) throw new NotFoundException('Estimate item not found');
      await this.requireDraft(client, cur.estimate_id);
      const quantity = dto.quantity ?? Number(cur.quantity);
      const rate = dto.rate ?? Number(cur.rate);
      const amount = round4(quantity * rate);
      return (
        await client.query(
          `update estimate_items set description = coalesce($2, description), unit = coalesce($3, unit),
             quantity = $4, rate = $5, amount = $6 where id = $1 returning ${I_COLS}`,
          [itemId, dto.description ?? null, dto.unit ?? null, quantity, rate, amount],
        )
      ).rows[0] as EstimateItem;
    });
  }

  async removeItem(ctx: Ctx, itemId: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select estimate_id from estimate_items where id = $1`, [itemId])).rows[0] as { estimate_id: string } | undefined;
      if (!cur) throw new NotFoundException('Estimate item not found');
      await this.requireDraft(client, cur.estimate_id);
      await client.query(`delete from estimate_items where id = $1`, [itemId]);
      return { deleted: true as const };
    });
  }

  async submitEstimate(ctx: Ctx, id: string, v: number): Promise<Estimate> {
    return this.transition(ctx, id, v, 'draft', 'submitted');
  }

  async approveEstimate(ctx: Ctx, id: string, v: number): Promise<Estimate> {
    const cur = (await this.getEstimate(ctx, id)).estimate;
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The estimate preparer cannot approve it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'approved');
  }

  async rejectEstimate(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<Estimate> {
    const cur = (await this.getEstimate(ctx, id)).estimate;
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The estimate preparer cannot reject it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<Estimate> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from estimates where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Estimate not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Estimate changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      const updated = (
        await client.query(
          `update estimates set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${E_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as Estimate | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'estimate', $1)`,
        [id, `estimate.${to}`],
      );
      return updated;
    });
  }
}
