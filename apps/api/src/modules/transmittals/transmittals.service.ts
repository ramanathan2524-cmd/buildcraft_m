import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { AddTransmittalItemDto, CreateTransmittalDto, UpdateTransmittalDto } from './dto/transmittals.dto';
import { transmittalAnalytics, type TransmittalAnalytics } from './transmittals.util';

export interface Transmittal {
  id: string;
  project_id: string;
  number: string;
  subject: string;
  to_party: string;
  attention: string | null;
  purpose: string;
  method: string;
  notes: string | null;
  status: string;
  issued_by: string | null;
  issued_at: string | null;
  acknowledged_by: string | null;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface TransmittalItem {
  id: string;
  transmittal_id: string;
  item_type: string;
  item_id: string | null;
  description: string | null;
  copies: number;
  media_asset_id: string | null;
  created_at: string;
}

const TRN_COLS = `id, project_id, number, subject, to_party, attention, purpose, method, notes,
  status, issued_by, issued_at, acknowledged_by, created_by, version, created_at`;
const ITEM_COLS = `id, transmittal_id, item_type, item_id, description, copies, media_asset_id, created_at`;

/** Which table a typed item references, for existence validation. */
const ITEM_TABLE: Record<string, string> = { drawing: 'drawings', submittal: 'submittals', ncr: 'ncrs' };

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class TransmittalsService {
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

  private async loadDraft(client: PoolClient, transmittalId: string, userId: string): Promise<{ project_id: string }> {
    const t = (await client.query('select project_id, status from transmittals where id = $1', [transmittalId])).rows[0] as
      | { project_id: string; status: string }
      | undefined;
    if (!t) throw new NotFoundException('Transmittal not found');
    if (!(await this.isProjectMember(client, t.project_id, userId))) throw new ForbiddenException('Not a member of this project');
    if (t.status !== 'draft') throw new BadRequestException('Only a draft transmittal can be edited');
    return t;
  }

  // --- Header ------------------------------------------------------------
  async create(ctx: Ctx, dto: CreateTransmittalDto): Promise<Transmittal> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from transmittals where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `TRN-${String(maxSeq + 1).padStart(3, '0')}`;
          return (
            await client.query(
              `insert into transmittals (org_id, project_id, number, subject, to_party, attention, purpose, method, notes, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, coalesce($6,'for_information'), coalesce($7,'portal'), $8, current_user_id())
               returning ${TRN_COLS}`,
              [dto.projectId, number, dto.subject, dto.toParty, dto.attention ?? null, dto.purpose ?? null, dto.method ?? null, dto.notes ?? null],
            )
          ).rows[0] as Transmittal;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a transmittal number — please retry');
  }

  async list(ctx: Ctx, projectId: string): Promise<Transmittal[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${TRN_COLS} from transmittals where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Transmittal[]),
    );
  }

  /** Project-wide document-control health: status/purpose mix + the awaiting-acknowledgement queue. */
  async analytics(ctx: Ctx, projectId: string): Promise<TransmittalAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select status, purpose, to_char(issued_at at time zone 'UTC', 'YYYY-MM-DD') as issued_at
             from transmittals where project_id = $1`,
          [projectId],
        )
        .then((r) => r.rows as { status: string; purpose: string; issued_at: string | null }[]),
    );
    return transmittalAnalytics(rows, new Date().toISOString());
  }

  async get(ctx: Ctx, id: string): Promise<{ transmittal: Transmittal; items: TransmittalItem[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const transmittal = (await client.query(`select ${TRN_COLS} from transmittals where id = $1`, [id])).rows[0] as Transmittal | undefined;
      if (!transmittal) return undefined;
      const items = (await client.query(`select ${ITEM_COLS} from transmittal_items where transmittal_id = $1 order by created_at`, [id])).rows as TransmittalItem[];
      return { transmittal, items };
    });
    if (!res) throw new NotFoundException('Transmittal not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdateTransmittalDto, expectedVersion: number): Promise<Transmittal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status, version from transmittals where id = $1', [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Transmittal not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Transmittal changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Only a draft transmittal can be edited');
      const updated = (
        await client.query(
          `update transmittals set
             subject = coalesce($2, subject),
             to_party = coalesce($3, to_party),
             attention = coalesce($4, attention),
             purpose = coalesce($5, purpose),
             method = coalesce($6, method),
             notes = coalesce($7, notes),
             version = version + 1
           where id = $1 and version = $8 returning ${TRN_COLS}`,
          [id, dto.subject ?? null, dto.toParty ?? null, dto.attention ?? null, dto.purpose ?? null, dto.method ?? null, dto.notes ?? null, expectedVersion],
        )
      ).rows[0] as Transmittal | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  // --- Items (draft only) ------------------------------------------------
  async addItem(ctx: Ctx, transmittalId: string, dto: AddTransmittalItemDto): Promise<TransmittalItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const t = await this.loadDraft(client, transmittalId, ctx.userId);
      if (dto.itemType !== 'other') {
        if (!dto.itemId) throw new BadRequestException(`itemId is required for a ${dto.itemType} item`);
        const table = ITEM_TABLE[dto.itemType];
        const ok = (await client.query(`select 1 from ${table} where id = $1 and project_id = $2`, [dto.itemId, t.project_id])).rows.length;
        if (!ok) throw new BadRequestException(`${dto.itemType} not found on this project`);
      }
      if (dto.mediaAssetId) {
        const ok = (await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, t.project_id])).rows.length;
        if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
      }
      return (
        await client.query(
          `insert into transmittal_items (org_id, transmittal_id, item_type, item_id, description, copies, media_asset_id)
             values (current_org_id(), $1, $2, $3, $4, coalesce($5,1), $6) returning ${ITEM_COLS}`,
          [transmittalId, dto.itemType, dto.itemId ?? null, dto.description ?? null, dto.copies ?? null, dto.mediaAssetId ?? null],
        )
      ).rows[0] as TransmittalItem;
    });
  }

  async removeItem(ctx: Ctx, itemId: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query('select transmittal_id from transmittal_items where id = $1', [itemId])).rows[0] as { transmittal_id: string } | undefined;
      if (!row) throw new NotFoundException('Item not found');
      await this.loadDraft(client, row.transmittal_id, ctx.userId); // draft + membership gate
      await client.query('delete from transmittal_items where id = $1', [itemId]);
      return { deleted: true };
    });
  }

  // --- Lifecycle ---------------------------------------------------------
  /** Issue a draft: requires at least one item; freezes the transmittal. */
  async issue(ctx: Ctx, id: string, expectedVersion: number): Promise<Transmittal> {
    return this.transition(ctx, id, expectedVersion, 'draft', 'issued', async (client) => {
      const n = Number(((await client.query('select count(*)::int as c from transmittal_items where transmittal_id = $1', [id])).rows[0] as { c: number }).c);
      if (n === 0) throw new BadRequestException('Add at least one document before issuing');
    });
  }

  /** Acknowledge receipt (recipient side). */
  async acknowledge(ctx: Ctx, id: string, expectedVersion: number): Promise<Transmittal> {
    return this.transition(ctx, id, expectedVersion, 'issued', 'acknowledged');
  }

  private async transition(
    ctx: Ctx,
    id: string,
    expectedVersion: number,
    from: string,
    to: string,
    precheck?: (client: PoolClient) => Promise<void>,
  ): Promise<Transmittal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status, version from transmittals where id = $1', [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Transmittal not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Transmittal changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      if (precheck) await precheck(client);
      const updated = (
        await client.query(
          `update transmittals set status = $2,
             issued_by = case when $2 = 'issued' then current_user_id() else issued_by end,
             issued_at = case when $2 = 'issued' then now() else issued_at end,
             acknowledged_by = case when $2 = 'acknowledged' then current_user_id() else acknowledged_by end,
             acknowledged_at = case when $2 = 'acknowledged' then now() else acknowledged_at end,
             version = version + 1 where id = $1 and version = $3 returning ${TRN_COLS}`,
          [id, to, expectedVersion],
        )
      ).rows[0] as Transmittal | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'transmittal', $1)`,
        [id, `transmittal.${to}`],
      );
      return updated;
    });
  }
}
