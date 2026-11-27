import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { ConsumeDto, CreateGrnDto, CreatePoDto } from './dto/inventory.dto';

export interface PurchaseOrder {
  id: string;
  project_id: string;
  number: string;
  vendor_id: string | null;
  status: string;
  total: string;
  version: number;
  created_at: string;
}
export interface StockBalance {
  item_key: string;
  unit: string;
  balance: string;
}

const PO_COLS = `id, project_id, number, vendor_id, status, total, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class InventoryService {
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

  private async nextNumber(client: PoolClient, table: string, projectId: string, prefix: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
             from ${table} where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `${prefix}-${String(max + 1).padStart(3, '0')}`;
  }

  private async balanceOf(client: PoolClient, projectId: string, itemKey: string): Promise<number> {
    const r = (
      await client.query(
        `select coalesce(sum(case when direction = 'out' then -quantity else quantity end), 0)::numeric as bal
           from stock_ledger where project_id = $1 and item_key = $2`,
        [projectId, itemKey],
      )
    ).rows[0] as { bal: string };
    return Number(r.bal);
  }

  // --- Purchase orders -----------------------------------------------------
  async createPo(ctx: Ctx, dto: CreatePoDto): Promise<PurchaseOrder> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          // PO creation is an org-level procurement action gated by po:create;
          // project membership is not required (procurement managers work across projects).
          const projectOk = (await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length;
          if (!projectOk) throw new BadRequestException('Project not found');
          const vendorOk = (await client.query('select 1 from vendors where id = $1', [dto.vendorId])).rows.length;
          if (!vendorOk) throw new BadRequestException('Vendor not found');
          if (dto.mrId) {
            const mrOk = (await client.query('select 1 from material_requests where id = $1 and project_id = $2', [dto.mrId, dto.projectId])).rows.length;
            if (!mrOk) throw new BadRequestException('mrId not found on this project');
          }
          const total = dto.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
          const number = await this.nextNumber(client, 'purchase_orders', dto.projectId, 'PO');
          const po = (
            await client.query(
              `insert into purchase_orders (org_id, project_id, number, vendor_id, mr_id, total, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, current_user_id()) returning ${PO_COLS}`,
              [dto.projectId, number, dto.vendorId, dto.mrId ?? null, total],
            )
          ).rows[0] as PurchaseOrder;
          for (const it of dto.items) {
            await client.query(
              `insert into purchase_order_items (org_id, po_id, description, quantity, unit, unit_price)
                 values (current_org_id(), $1, $2, $3, coalesce($4,'nos'), $5)`,
              [po.id, it.description, it.quantity, it.unit ?? null, it.unitPrice],
            );
          }
          return po;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a PO number — please retry');
  }

  async issuePo(ctx: Ctx, id: string, expectedVersion: number): Promise<PurchaseOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from purchase_orders where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Purchase order not found');
      if (cur.version !== expectedVersion) throw new ConflictException('PO changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Only draft POs can be issued');
      const updated = (
        await client.query(
          `update purchase_orders set status = 'issued', issued_by = current_user_id(), issued_at = now(),
             version = version + 1 where id = $1 and version = $2 returning ${PO_COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as PurchaseOrder | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async listPos(ctx: Ctx, projectId: string): Promise<PurchaseOrder[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${PO_COLS} from purchase_orders where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as PurchaseOrder[]),
    );
  }

  async getPo(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const po = (await client.query(`select ${PO_COLS} from purchase_orders where id = $1`, [id])).rows[0] as PurchaseOrder | undefined;
      if (!po) throw new NotFoundException('Purchase order not found');
      const items = (
        await client.query(`select id, description, quantity, unit, unit_price, received_qty from purchase_order_items where po_id = $1 order by created_at`, [id])
      ).rows;
      return { po, items };
    });
  }

  // --- Goods receipt → stock ledger (append-only) --------------------------
  async createGrn(ctx: Ctx, poId: string, dto: CreateGrnDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const po = (await client.query(`select id, project_id, status from purchase_orders where id = $1`, [poId])).rows[0] as
        | { id: string; project_id: string; status: string }
        | undefined;
      if (!po) throw new NotFoundException('Purchase order not found');
      if (po.status !== 'issued') throw new BadRequestException(`PO is ${po.status}; only an issued PO can be received`);

      const number = await this.nextNumber(client, 'goods_receipts', po.project_id, 'GRN');
      const grn = (
        await client.query(
          `insert into goods_receipts (org_id, project_id, po_id, number, notes, received_by)
             values (current_org_id(), $1, $2, $3, $4, current_user_id()) returning id, number`,
          [po.project_id, poId, number, dto.notes ?? null],
        )
      ).rows[0] as { id: string; number: string };

      for (const line of dto.lines) {
        const item = (
          await client.query(
            `select id, description, quantity, received_qty, unit from purchase_order_items where id = $1 and po_id = $2 for update`,
            [line.poItemId, poId],
          )
        ).rows[0] as { id: string; description: string; quantity: string; received_qty: string; unit: string } | undefined;
        if (!item) throw new BadRequestException('poItemId not on this PO');
        const remaining = Number(item.quantity) - Number(item.received_qty);
        if (line.quantityReceived > remaining + 1e-9) {
          throw new BadRequestException(`Received qty exceeds remaining (${remaining}) for "${item.description}"`);
        }
        await client.query(`update purchase_order_items set received_qty = received_qty + $2 where id = $1`, [item.id, line.quantityReceived]);
        await client.query(
          `insert into goods_receipt_items (org_id, grn_id, po_item_id, quantity_received)
             values (current_org_id(), $1, $2, $3)`,
          [grn.id, item.id, line.quantityReceived],
        );
        const newBal = (await this.balanceOf(client, po.project_id, item.description)) + line.quantityReceived;
        await client.query(
          `insert into stock_ledger (org_id, project_id, item_key, direction, quantity, unit, balance_after, ref_type, ref_id, created_by)
             values (current_org_id(), $1, $2, 'in', $3, $4, $5, 'grn', $6, current_user_id())`,
          [po.project_id, item.description, line.quantityReceived, item.unit, newBal, grn.id],
        );
      }

      const open = Number(
        ((await client.query(`select count(*)::int as n from purchase_order_items where po_id = $1 and received_qty < quantity`, [poId])).rows[0] as { n: number }).n,
      );
      if (open === 0) {
        await client.query(`update purchase_orders set status = 'received', version = version + 1 where id = $1`, [poId]);
      }
      return { grn, poFullyReceived: open === 0 };
    });
  }

  // --- Inventory + consumption --------------------------------------------
  async balances(ctx: Ctx, projectId: string): Promise<StockBalance[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select item_key, max(unit) as unit,
                  sum(case when direction = 'out' then -quantity else quantity end)::numeric as balance
             from stock_ledger where project_id = $1 group by item_key order by item_key`,
          [projectId],
        )
        .then((r) => r.rows as StockBalance[]),
    );
  }

  async ledger(ctx: Ctx, projectId: string, itemKey?: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select item_key, direction, quantity, unit, balance_after, ref_type, created_at from stock_ledger
             where project_id = $1 ${itemKey ? 'and item_key = $2' : ''} order by created_at desc limit 500`,
          itemKey ? [projectId, itemKey] : [projectId],
        )
        .then((r) => r.rows),
    );
  }

  async consume(ctx: Ctx, dto: ConsumeDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      const bal = await this.balanceOf(client, dto.projectId, dto.itemKey);
      if (bal < dto.quantity - 1e-9) {
        throw new BadRequestException(`Insufficient stock for "${dto.itemKey}" (available ${bal})`);
      }
      const newBal = bal - dto.quantity;
      await client.query(
        `insert into stock_ledger (org_id, project_id, item_key, direction, quantity, unit, balance_after, ref_type, created_by)
           values (current_org_id(), $1, $2, 'out', $3, coalesce($4,'nos'), $5, 'consumption', current_user_id())`,
        [dto.projectId, dto.itemKey, dto.quantity, dto.unit ?? null, newBal],
      );
      return { itemKey: dto.itemKey, balance: newBal };
    });
  }
}
