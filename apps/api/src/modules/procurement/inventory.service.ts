import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import type { BrandingRow } from '../branding/branding.util';
import { ConsumeDto, CreateGrnDto, CreatePoDto, PoAcknowledgeDto } from './dto/inventory.dto';
import {
  acknowledgeError,
  canSharePo,
  hashToken,
  PO_SHARE_TTL_DAYS,
  VENDOR_PORTAL_TTL_DAYS,
  toPublicPoView,
  toPublicVendorView,
  type PoShareItemRow,
  type PoShareRow,
  type PublicPoView,
  type PublicVendorView,
  type VendorPoSummaryRow,
} from './po-share.util';
import { procurementAnalytics, type PoAnalyticsRow, type ProcurementAnalytics } from './procurement.util';
import { inventoryAnalytics, type InventoryAnalytics } from './inventory.util';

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

  /**
   * Purchase-order spend analytics: status mix + committed / received /
   * outstanding / draft spend and a per-vendor committed-spend breakdown.
   * Org-wide when projectId is omitted, otherwise scoped to that project.
   */
  async poAnalytics(ctx: Ctx, projectId?: string): Promise<ProcurementAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select po.status, po.total, po.vendor_id, v.name as vendor_name
             from purchase_orders po
             left join vendors v on v.id = po.vendor_id
            ${projectId ? 'where po.project_id = $1' : ''}`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as PoAnalyticsRow[]),
    );
    return procurementAnalytics(rows);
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

  // --- Vendor portal: tokenized PO share links ----------------------------

  /** Mint a one-off vendor share link for an issued/received PO. Returns the raw token ONCE. */
  async createPoShareLink(ctx: Ctx, id: string): Promise<{ token: string; expiresAt: string }> {
    const orgId = this.requireOrg(ctx);
    const token = randomBytes(32).toString('base64url');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status from purchase_orders where id = $1 for update', [id]))
        .rows[0] as { status: string } | undefined;
      if (!cur) throw new NotFoundException('Purchase order not found');
      if (!canSharePo(cur.status)) throw new BadRequestException('Only an issued purchase order can be shared');
      const row = (
        await client.query(
          `update purchase_orders
              set share_token_hash = $2,
                  share_token_expires_at = now() + make_interval(days => $3)
            where id = $1
            returning share_token_expires_at`,
          [id, hashToken(token), PO_SHARE_TTL_DAYS],
        )
      ).rows[0] as { share_token_expires_at: string };
      await this.audit(client, 'po.share.create', id);
      return { token, expiresAt: row.share_token_expires_at };
    });
  }

  /** Revoke a PO's share link (the raw token stops resolving immediately). */
  async revokePoShareLink(ctx: Ctx, id: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select id from purchase_orders where id = $1 for update', [id]))
        .rows[0] as { id: string } | undefined;
      if (!cur) throw new NotFoundException('Purchase order not found');
      await client.query(
        'update purchase_orders set share_token_hash = null, share_token_expires_at = null where id = $1',
        [id],
      );
      await this.audit(client, 'po.share.revoke', id);
    });
  }

  /** Resolve a raw share token to its (org, po) via the SECURITY DEFINER function. */
  private async resolvePoToken(token: string): Promise<{ orgId: string; poId: string }> {
    const rows = await this.db.query<{ org_id: string; po_id: string }>(
      'select org_id, po_id from resolve_po_share_token($1)',
      [hashToken(token)],
    );
    if (rows.length === 0) throw new NotFoundException('This purchase-order link is invalid or has expired');
    return { orgId: rows[0].org_id, poId: rows[0].po_id };
  }

  private async loadBranding(client: PoolClient): Promise<BrandingRow | undefined> {
    return (
      await client.query('select display_name, brand_color, support_email, support_url from org_branding limit 1')
    ).rows[0] as BrandingRow | undefined;
  }

  /**
   * Read a PO as a safe public projection. With `vendorScope` set (the
   * vendor-wide portal drill-down) the row must belong to that vendor and be
   * in a vendor-visible state, so one vendor's link can never reach another
   * vendor's PO or a draft/cancelled order — an out-of-scope id resolves to the
   * same 404 as a missing one. `canSharePo` re-asserts the state in JS as a
   * belt-and-suspenders check over the SQL filter.
   */
  private async readPublicPo(client: PoolClient, poId: string, vendorScope?: string): Promise<PublicPoView> {
    const scoped = vendorScope !== undefined;
    const po = (
      await client.query(
        `select po.number, po.status, po.total, po.issued_at,
                po.vendor_ack_at, po.vendor_ack_name, po.vendor_ack_note, v.name as vendor_name
           from purchase_orders po left join vendors v on v.id = po.vendor_id
          where po.id = $1${scoped ? " and po.vendor_id = $2 and po.status in ('issued','received')" : ''}`,
        scoped ? [poId, vendorScope] : [poId],
      )
    ).rows[0] as (PoShareRow & { vendor_name: string | null }) | undefined;
    if (!po || (scoped && !canSharePo(po.status))) {
      throw new NotFoundException('This purchase-order link is invalid or has expired');
    }
    const items = (
      await client.query(
        'select description, quantity, unit, unit_price, received_qty from purchase_order_items where po_id = $1 order by created_at',
        [poId],
      )
    ).rows as PoShareItemRow[];
    return toPublicPoView(po, items, po.vendor_name, await this.loadBranding(client));
  }

  /** Unauthenticated: view a shared PO (org context set, no user). */
  async publicPoView(token: string): Promise<PublicPoView> {
    const { orgId, poId } = await this.resolvePoToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, (client) => this.readPublicPo(client, poId));
  }

  /** Unauthenticated: a vendor acknowledges the order once (name + optional note). */
  async publicPoAcknowledge(token: string, dto: PoAcknowledgeDto): Promise<PublicPoView> {
    const { orgId, poId } = await this.resolvePoToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const cur = (
        await client.query('select status, vendor_ack_at from purchase_orders where id = $1 for update', [poId])
      ).rows[0] as { status: string; vendor_ack_at: string | null } | undefined;
      if (!cur) throw new NotFoundException('This purchase-order link is invalid or has expired');
      const err = acknowledgeError(cur.status, cur.vendor_ack_at !== null);
      if (err) throw new BadRequestException(err);
      await client.query(
        `update purchase_orders
            set vendor_ack_at = now(), vendor_ack_name = $2, vendor_ack_note = $3
          where id = $1`,
        [poId, dto.name, dto.note ?? null],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), null, 'po.acknowledge.public', 'purchase_order', $1)`,
        [poId],
      );
      return this.readPublicPo(client, poId);
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'purchase_order', $2)`,
      [action, resourceId],
    );
  }

  // --- Vendor-wide portal: one link for all of a vendor's POs --------------

  /** Mint a vendor-wide portal link (90-day). Returns the raw token ONCE. */
  async createVendorShareLink(ctx: Ctx, vendorId: string): Promise<{ token: string; expiresAt: string }> {
    const orgId = this.requireOrg(ctx);
    const token = randomBytes(32).toString('base64url');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select id from vendors where id = $1 for update', [vendorId]))
        .rows[0] as { id: string } | undefined;
      if (!cur) throw new NotFoundException('Vendor not found');
      const row = (
        await client.query(
          `update vendors
              set share_token_hash = $2,
                  share_token_expires_at = now() + make_interval(days => $3)
            where id = $1
            returning share_token_expires_at`,
          [vendorId, hashToken(token), VENDOR_PORTAL_TTL_DAYS],
        )
      ).rows[0] as { share_token_expires_at: string };
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'vendor.share.create', 'vendor', $1)`,
        [vendorId],
      );
      return { token, expiresAt: row.share_token_expires_at };
    });
  }

  /** Revoke a vendor's portal link. */
  async revokeVendorShareLink(ctx: Ctx, vendorId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select id from vendors where id = $1 for update', [vendorId]))
        .rows[0] as { id: string } | undefined;
      if (!cur) throw new NotFoundException('Vendor not found');
      await client.query('update vendors set share_token_hash = null, share_token_expires_at = null where id = $1', [vendorId]);
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'vendor.share.revoke', 'vendor', $1)`,
        [vendorId],
      );
    });
  }

  /** Resolve a raw vendor-portal token to its (org, vendor) via the SECURITY DEFINER function. */
  private async resolveVendorToken(token: string): Promise<{ orgId: string; vendorId: string }> {
    const rows = await this.db.query<{ org_id: string; vendor_id: string }>(
      'select org_id, vendor_id from resolve_vendor_token($1)',
      [hashToken(token)],
    );
    if (rows.length === 0) throw new NotFoundException('This vendor link is invalid or has expired');
    return { orgId: rows[0].org_id, vendorId: rows[0].vendor_id };
  }

  /** Unauthenticated: a vendor views all their issued/received POs under one link. */
  async publicVendorView(token: string): Promise<PublicVendorView> {
    const { orgId, vendorId } = await this.resolveVendorToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const vendor = (await client.query('select name from vendors where id = $1', [vendorId]))
        .rows[0] as { name: string } | undefined;
      if (!vendor) throw new NotFoundException('This vendor link is invalid or has expired');
      const pos = (
        await client.query(
          `select po.number, po.status, po.total, po.issued_at, po.vendor_ack_at,
                  (select count(*)::int from purchase_order_items i where i.po_id = po.id) as item_count
             from purchase_orders po
            where po.vendor_id = $1 and po.status in ('issued','received')
            order by po.issued_at desc nulls last, po.created_at desc`,
          [vendorId],
        )
      ).rows as VendorPoSummaryRow[];
      return toPublicVendorView(vendor.name, pos, await this.loadBranding(client));
    });
  }

  /**
   * Unauthenticated: drill into one of a vendor's POs from the vendor-wide
   * portal — the full order (line items, delivery progress). Scoped to the
   * token's vendor and the vendor-visible states, so the link reaches only
   * that vendor's issued/received orders (any other id → 404).
   */
  async publicVendorPoView(token: string, poId: string): Promise<PublicPoView> {
    const { orgId, vendorId } = await this.resolveVendorToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, (client) => this.readPublicPo(client, poId, vendorId));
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

  /** Project-wide stock-position health: in-stock / depleted / negative counts + the negative exception queue. */
  async analytics(ctx: Ctx, projectId: string): Promise<InventoryAnalytics> {
    const rows = await this.balances(ctx, projectId);
    return inventoryAnalytics(rows);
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
