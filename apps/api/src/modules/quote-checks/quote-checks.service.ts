import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { requireMember, requireUpdated, tenantOf, writeAudit, type Ctx } from '../../common/db/tenant-helpers';
import { DbService } from '../../db/db.service';
import type { CreateQuoteCheckDto, SaveQuoteCheckDto } from './quote-checks.dto';
import { checkQuote, normText, type PriceSeen, type QuoteLine } from './quote-checks.util';

interface Row {
  id: string; project_id: string; title: string; vendor_name: string; lines: QuoteLine[]; tax_pct: number | null; stated_total: number | null;
  decision: string; note: string | null; version: number; created_at: string;
}
const COLS = `id, project_id, title, vendor_name, lines, tax_pct::float8 as tax_pct, stated_total::float8 as stated_total, decision, note, version, created_at`;
const NORM = (c: string) => `btrim(regexp_replace(lower(${c}), '[\\s,.;:()/-]+', ' ', 'g'))`;

@Injectable()
export class QuoteChecksService {
  constructor(private readonly db: DbService) {}

  /** What was paid or quoted before for the same items. A vendor's own quotes do not count as a comparison. */
  private async prices(client: PoolClient, items: string[]): Promise<(PriceSeen & { vendor: string | null })[]> {
    if (!items.length) return [];
    return (await client.query(
      `select i.description as item, i.unit, i.unit_price::float8 as rate, 'order' as source, null as vendor
         from purchase_order_items i join purchase_orders o on o.id = i.po_id
        where o.status in ('issued','received') and i.unit_price > 0 and ${NORM('i.description')} = any($1)
       union all
       select r.description, r.unit, q.unit_price::float8, 'quote', lower(v.name)
         from quotation_items q join quotations t on t.id = q.quotation_id join rfq_items r on r.id = q.rfq_item_id join vendors v on v.id = t.vendor_id
        where t.status = 'submitted' and q.unit_price > 0 and ${NORM('r.description')} = any($1)
        limit 5000`, [items])).rows as (PriceSeen & { vendor: string | null })[];
  }

  private async all(client: PoolClient, projectId: string) {
    const rows = (await client.query(`select ${COLS} from quote_checks where project_id = $1 order by created_at desc limit 200`, [projectId])).rows as Row[];
    const seen = await this.prices(client, [...new Set(rows.flatMap((r) => r.lines.map((l) => normText(l.description))))]);
    return rows.map((r) => ({
      ...r, result: checkQuote(r.lines, r.tax_pct, r.stated_total, seen.filter((p) => p.vendor !== r.vendor_name.toLowerCase())),
    }));
  }

  list(ctx: Ctx, projectId: string) {
    return this.db.withTenant(tenantOf(ctx), (client) => this.all(client, projectId));
  }

  private values(dto: SaveQuoteCheckDto) {
    return [dto.title, dto.vendorName, JSON.stringify(dto.lines), dto.taxPct ?? null, dto.statedTotal ?? null, dto.decision, dto.note || null];
  }

  async create(ctx: Ctx, dto: CreateQuoteCheckDto) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      await requireMember(client, dto.projectId);
      const { id } = (await client.query(
        `insert into quote_checks (org_id, project_id, title, vendor_name, lines, tax_pct, stated_total, decision, note, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, current_user_id()) returning id`, [dto.projectId, ...this.values(dto)])).rows[0] as { id: string };
      await writeAudit(client, 'quote_check.created', 'quote_check', id, { title: dto.title });
      return { id, checks: await this.all(client, dto.projectId) };
    });
  }

  private async load(client: PoolClient, id: string) {
    const row = (await client.query('select project_id, decision from quote_checks where id = $1', [id])).rows[0] as { project_id: string; decision: string } | undefined;
    if (!row) throw new NotFoundException('Quotation check not found');
    await requireMember(client, row.project_id);
    return row;
  }

  async save(ctx: Ctx, id: string, dto: SaveQuoteCheckDto, version: number) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const cur = await this.load(client, id);
      const res = await client.query(
        `update quote_checks set title = $3, vendor_name = $4, lines = $5, tax_pct = $6, stated_total = $7, decision = $8, note = $9, version = version + 1
          where id = $1 and version = $2`, [id, version, ...this.values(dto)]);
      requireUpdated(res.rowCount);
      if (cur.decision !== dto.decision) await writeAudit(client, 'quote_check.decided', 'quote_check', id, { from: cur.decision, to: dto.decision });
      return { id, checks: await this.all(client, cur.project_id) };
    });
  }

  async remove(ctx: Ctx, id: string) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const cur = await this.load(client, id);
      await client.query('delete from quote_checks where id = $1', [id]);
      await writeAudit(client, 'quote_check.deleted', 'quote_check', id);
      return this.all(client, cur.project_id);
    });
  }
}
