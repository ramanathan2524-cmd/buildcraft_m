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
  AddRfqItemDto,
  AddRfqVendorDto,
  AwardRfqDto,
  CreateRfqDto,
  RecordQuotationDto,
} from './dto/rfqs.dto';
import { rfqAnalytics, type RfqAnalytics } from './rfqs.util';

export interface Rfq {
  id: string;
  project_id: string;
  number: string;
  title: string;
  mr_id: string | null;
  status: string;
  due_date: string | null;
  notes: string | null;
  awarded_quote_id: string | null;
  version: number;
  created_at: string;
}
export interface RfqItem {
  id: string;
  description: string;
  quantity: string;
  unit: string;
}
export interface RfqVendor {
  id: string;
  vendor_id: string;
  vendor_name: string;
  status: string;
}
export interface Quotation {
  id: string;
  vendor_id: string;
  vendor_name: string;
  status: string;
  total: string;
  lead_time_days: number | null;
  notes: string | null;
  submitted_at: string;
  version: number;
}
export interface QuotationLine {
  quotation_id: string;
  rfq_item_id: string;
  unit_price: string;
  amount: string;
  note: string | null;
}

const RFQ_COLS = `id, project_id, number, title, mr_id, status, due_date, notes,
  awarded_quote_id, version, created_at`;

const round4 = (n: number): number => Math.round((n + Number.EPSILON) * 1e4) / 1e4;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class RfqsService {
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

  /** Vendors must all exist in this org; returns the de-duplicated id set. */
  private async assertVendors(client: PoolClient, vendorIds: string[]): Promise<string[]> {
    const ids = [...new Set(vendorIds)];
    if (ids.length === 0) return ids;
    const found = (await client.query('select id from vendors where id = any($1::uuid[])', [ids])).rows as { id: string }[];
    if (found.length !== ids.length) throw new BadRequestException('One or more vendors not found in this organization');
    return ids;
  }

  async create(ctx: Ctx, dto: CreateRfqDto): Promise<Rfq> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (dto.mrId) {
            const ok = (await client.query('select 1 from material_requests where id = $1 and project_id = $2', [dto.mrId, dto.projectId])).rows.length;
            if (!ok) throw new BadRequestException('mrId not found on this project');
          }
          const vendorIds = await this.assertVendors(client, dto.vendorIds ?? []);
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                   from rfqs where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `RFQ-${String(maxSeq + 1).padStart(3, '0')}`;
          const rfq = (
            await client.query(
              `insert into rfqs (org_id, project_id, number, title, mr_id, due_date, notes, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, current_user_id())
               returning ${RFQ_COLS}`,
              [dto.projectId, number, dto.title, dto.mrId ?? null, dto.dueDate ?? null, dto.notes ?? null],
            )
          ).rows[0] as Rfq;
          for (const it of dto.items) {
            await client.query(
              `insert into rfq_items (org_id, rfq_id, description, quantity, unit)
                 values (current_org_id(), $1, $2, $3, coalesce($4,'nos'))`,
              [rfq.id, it.description, it.quantity, it.unit ?? null],
            );
          }
          for (const vid of vendorIds) {
            await client.query(
              `insert into rfq_vendors (org_id, rfq_id, vendor_id) values (current_org_id(), $1, $2)`,
              [rfq.id, vid],
            );
          }
          return rfq;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an RFQ number — please retry');
  }

  async list(ctx: Ctx, projectId: string): Promise<Rfq[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${RFQ_COLS} from rfqs where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Rfq[]),
    );
  }

  /** Project-wide sourcing health: status mix, open/overdue queue, vendor response rate, awarded value. */
  async analytics(ctx: Ctx, projectId: string): Promise<RfqAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select r.status,
                  to_char(r.due_date, 'YYYY-MM-DD') as due_date,
                  (select count(*) from rfq_vendors rv where rv.rfq_id = r.id) as invited,
                  (select count(distinct q.vendor_id) from quotations q where q.rfq_id = r.id and q.status = 'submitted') as quoted,
                  (select aq.total from quotations aq where aq.id = r.awarded_quote_id) as awarded_total
             from rfqs r where r.project_id = $1`,
          [projectId],
        )
        .then((r) => r.rows as { status: string; due_date: string | null; invited: string; quoted: string; awarded_total: string | null }[]),
    );
    return rfqAnalytics(rows, new Date().toISOString());
  }

  async get(
    ctx: Ctx,
    id: string,
  ): Promise<{ rfq: Rfq; items: RfqItem[]; vendors: RfqVendor[]; quotations: Quotation[]; lines: QuotationLine[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rfq = (await client.query(`select ${RFQ_COLS} from rfqs where id = $1`, [id])).rows[0] as Rfq | undefined;
      if (!rfq) return undefined;
      const items = (await client.query('select id, description, quantity, unit from rfq_items where rfq_id = $1 order by created_at', [id])).rows as RfqItem[];
      const vendors = (
        await client.query(
          `select rv.id, rv.vendor_id, v.name as vendor_name, rv.status
             from rfq_vendors rv join vendors v on v.id = rv.vendor_id
            where rv.rfq_id = $1 order by v.name`,
          [id],
        )
      ).rows as RfqVendor[];
      const quotations = (
        await client.query(
          `select q.id, q.vendor_id, v.name as vendor_name, q.status, q.total, q.lead_time_days,
                  q.notes, q.submitted_at, q.version
             from quotations q join vendors v on v.id = q.vendor_id
            where q.rfq_id = $1 order by q.total asc`,
          [id],
        )
      ).rows as Quotation[];
      const lines = (
        await client.query(
          `select qi.quotation_id, qi.rfq_item_id, qi.unit_price, qi.amount, qi.note
             from quotation_items qi join quotations q on q.id = qi.quotation_id
            where q.rfq_id = $1`,
          [id],
        )
      ).rows as QuotationLine[];
      return { rfq, items, vendors, quotations, lines };
    });
    if (!res) throw new NotFoundException('RFQ not found');
    return res;
  }

  private async loadForEdit(client: PoolClient, id: string): Promise<{ status: string; version: number }> {
    const cur = (await client.query('select status, version from rfqs where id = $1', [id])).rows[0] as { status: string; version: number } | undefined;
    if (!cur) throw new NotFoundException('RFQ not found');
    return cur;
  }

  async addItem(ctx: Ctx, id: string, dto: AddRfqItemDto): Promise<RfqItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadForEdit(client, id);
      if (cur.status !== 'draft') throw new BadRequestException('Items can only be changed while the RFQ is a draft');
      return (
        await client.query(
          `insert into rfq_items (org_id, rfq_id, description, quantity, unit)
             values (current_org_id(), $1, $2, $3, coalesce($4,'nos'))
           returning id, description, quantity, unit`,
          [id, dto.description, dto.quantity, dto.unit ?? null],
        )
      ).rows[0] as RfqItem;
    });
  }

  async removeItem(ctx: Ctx, itemId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query('select rfq_id from rfq_items where id = $1', [itemId])).rows[0] as { rfq_id: string } | undefined;
      if (!row) throw new NotFoundException('RFQ item not found');
      const rfq = await this.loadForEdit(client, row.rfq_id);
      if (rfq.status !== 'draft') throw new BadRequestException('Items can only be changed while the RFQ is a draft');
      await client.query('delete from rfq_items where id = $1', [itemId]);
    });
  }

  async addVendor(ctx: Ctx, id: string, dto: AddRfqVendorDto): Promise<RfqVendor> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadForEdit(client, id);
      if (cur.status !== 'draft') throw new BadRequestException('Vendors can only be changed while the RFQ is a draft');
      await this.assertVendors(client, [dto.vendorId]);
      try {
        const row = (
          await client.query(
            `insert into rfq_vendors (org_id, rfq_id, vendor_id) values (current_org_id(), $1, $2) returning id, vendor_id, status`,
            [id, dto.vendorId],
          )
        ).rows[0] as { id: string; vendor_id: string; status: string };
        const name = (await client.query('select name from vendors where id = $1', [dto.vendorId])).rows[0] as { name: string };
        return { ...row, vendor_name: name.name };
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('Vendor already invited');
        throw e;
      }
    });
  }

  async removeVendor(ctx: Ctx, rfqVendorId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query('select rfq_id from rfq_vendors where id = $1', [rfqVendorId])).rows[0] as { rfq_id: string } | undefined;
      if (!row) throw new NotFoundException('Invited vendor not found');
      const rfq = await this.loadForEdit(client, row.rfq_id);
      if (rfq.status !== 'draft') throw new BadRequestException('Vendors can only be changed while the RFQ is a draft');
      await client.query('delete from rfq_vendors where id = $1', [rfqVendorId]);
    });
  }

  async send(ctx: Ctx, id: string, expectedVersion: number): Promise<Rfq> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadForEdit(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('RFQ changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException(`Cannot send an RFQ that is ${cur.status}`);
      const itemCount = Number((await client.query('select count(*) as c from rfq_items where rfq_id = $1', [id])).rows[0].c);
      if (itemCount === 0) throw new BadRequestException('Add at least one item before sending');
      const vendorCount = Number((await client.query('select count(*) as c from rfq_vendors where rfq_id = $1', [id])).rows[0].c);
      if (vendorCount === 0) throw new BadRequestException('Invite at least one vendor before sending');
      return this.setStatus(client, id, expectedVersion, 'sent');
    });
  }

  async cancel(ctx: Ctx, id: string, expectedVersion: number): Promise<Rfq> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadForEdit(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('RFQ changed — refetch and retry');
      if (!['draft', 'sent'].includes(cur.status)) throw new BadRequestException(`Cannot cancel an RFQ that is ${cur.status}`);
      return this.setStatus(client, id, expectedVersion, 'cancelled');
    });
  }

  private async setStatus(client: PoolClient, id: string, expectedVersion: number, to: string, awardedQuoteId?: string): Promise<Rfq> {
    const updated = (
      await client.query(
        `update rfqs set status = $2, awarded_quote_id = $3, version = version + 1
           where id = $1 and version = $4 returning ${RFQ_COLS}`,
        [id, to, awardedQuoteId ?? null, expectedVersion],
      )
    ).rows[0] as Rfq | undefined;
    if (!updated) throw new ConflictException('Concurrent modification');
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $2, 'rfq', $1)`,
      [id, `rfq.${to}`],
    );
    return updated;
  }

  /** Record a vendor's quotation with a unit price per RFQ line. */
  async recordQuotation(ctx: Ctx, id: string, dto: RecordQuotationDto): Promise<Quotation> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rfq = (await client.query('select status from rfqs where id = $1', [id])).rows[0] as { status: string } | undefined;
      if (!rfq) throw new NotFoundException('RFQ not found');
      if (rfq.status !== 'sent') throw new BadRequestException(`Quotations can only be recorded while the RFQ is sent (it is ${rfq.status})`);
      const invited = (await client.query('select id from rfq_vendors where rfq_id = $1 and vendor_id = $2', [id, dto.vendorId])).rows[0] as { id: string } | undefined;
      if (!invited) throw new BadRequestException('This vendor was not invited to the RFQ');

      // Every line must reference a distinct item that belongs to this RFQ.
      const items = (await client.query('select id, quantity from rfq_items where rfq_id = $1', [id])).rows as { id: string; quantity: string }[];
      const qtyById = new Map(items.map((i) => [i.id, Number(i.quantity)]));
      const seen = new Set<string>();
      let total = 0;
      const lines = dto.lines.map((l) => {
        const qty = qtyById.get(l.rfqItemId);
        if (qty === undefined) throw new BadRequestException(`Line ${l.rfqItemId} is not an item of this RFQ`);
        if (seen.has(l.rfqItemId)) throw new BadRequestException('Duplicate line for the same item');
        seen.add(l.rfqItemId);
        const amount = round4(qty * l.unitPrice);
        total = round4(total + amount);
        return { rfqItemId: l.rfqItemId, unitPrice: l.unitPrice, amount, note: l.note ?? null };
      });

      let quotation: Quotation;
      try {
        const q = (
          await client.query(
            `insert into quotations (org_id, rfq_id, vendor_id, total, lead_time_days, notes, submitted_by)
               values (current_org_id(), $1, $2, $3, $4, $5, current_user_id())
             returning id, vendor_id, status, total, lead_time_days, notes, submitted_at, version`,
            [id, dto.vendorId, total, dto.leadTimeDays ?? null, dto.notes ?? null],
          )
        ).rows[0] as Omit<Quotation, 'vendor_name'>;
        const name = (await client.query('select name from vendors where id = $1', [dto.vendorId])).rows[0] as { name: string };
        quotation = { ...q, vendor_name: name.name };
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('This vendor already has a quotation — withdraw it first to re-quote');
        throw e;
      }
      for (const l of lines) {
        await client.query(
          `insert into quotation_items (org_id, quotation_id, rfq_item_id, unit_price, amount, note)
             values (current_org_id(), $1, $2, $3, $4, $5)`,
          [quotation.id, l.rfqItemId, l.unitPrice, l.amount, l.note],
        );
      }
      await client.query(`update rfq_vendors set status = 'quoted' where id = $1`, [invited.id]);
      return quotation;
    });
  }

  async withdrawQuotation(ctx: Ctx, quotationId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const q = (await client.query('select rfq_id, vendor_id, status from quotations where id = $1', [quotationId])).rows[0] as
        | { rfq_id: string; vendor_id: string; status: string }
        | undefined;
      if (!q) throw new NotFoundException('Quotation not found');
      if (q.status === 'withdrawn') return;
      const rfq = (await client.query('select awarded_quote_id from rfqs where id = $1', [q.rfq_id])).rows[0] as { awarded_quote_id: string | null };
      if (rfq.awarded_quote_id === quotationId) throw new BadRequestException('Cannot withdraw the awarded quotation');
      await client.query(`update quotations set status = 'withdrawn' where id = $1`, [quotationId]);
      await client.query(`update rfq_vendors set status = 'invited' where rfq_id = $1 and vendor_id = $2`, [q.rfq_id, q.vendor_id]);
    });
  }

  async award(ctx: Ctx, id: string, dto: AwardRfqDto, expectedVersion: number): Promise<Rfq> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadForEdit(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('RFQ changed — refetch and retry');
      if (cur.status !== 'sent') throw new BadRequestException(`Cannot award an RFQ that is ${cur.status}`);
      const q = (await client.query('select status from quotations where id = $1 and rfq_id = $2', [dto.quotationId, id])).rows[0] as { status: string } | undefined;
      if (!q) throw new BadRequestException('Quotation does not belong to this RFQ');
      if (q.status !== 'submitted') throw new BadRequestException('Cannot award a withdrawn quotation');
      return this.setStatus(client, id, expectedVersion, 'awarded', dto.quotationId);
    });
  }
}
