import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreateReceiptDto, DecideDto } from './dto/receipts.dto';
import { receiptAnalytics, type ReceiptAnalytics } from './receipts.util';

export interface Receipt {
  id: string;
  project_id: string;
  ra_bill_id: string;
  number: string;
  amount: string;
  method: string;
  reference: string | null;
  status: string;
  created_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
}

const COLS = `id, project_id, ra_bill_id, number, amount, method, reference,
  status, created_by, approved_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ReceiptsService {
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
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from receipts where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `RCP-${String(max + 1).padStart(4, '0')}`;
  }

  private async approvedReceiptsFor(client: PoolClient, raBillId: string): Promise<number> {
    return Number(
      (
        (await client.query(`select coalesce(sum(amount), 0) as s from receipts where ra_bill_id = $1 and status = 'approved'`, [raBillId])).rows[0] as { s: string }
      ).s,
    );
  }

  async createReceipt(ctx: Ctx, raBillId: string, dto: CreateReceiptDto): Promise<Receipt> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const bill = (await client.query(`select project_id, status from ra_bills where id = $1`, [raBillId])).rows[0] as
            | { project_id: string; status: string }
            | undefined;
          if (!bill) throw new BadRequestException('RA bill not found');
          if (!(await this.isProjectMember(client, bill.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (bill.status !== 'certified') throw new BadRequestException('Receipts can only be recorded against a certified RA bill');
          const number = await this.nextNumber(client, bill.project_id);
          return (
            await client.query(
              `insert into receipts (org_id, project_id, ra_bill_id, number, amount, method, reference, received_on, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id()) returning ${COLS}`,
              [bill.project_id, raBillId, number, dto.amount, dto.method ?? 'bank', dto.reference ?? null, dto.receivedOn ?? null],
            )
          ).rows[0] as Receipt;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a receipt number — please retry');
  }

  async listReceipts(ctx: Ctx, projectId: string): Promise<Receipt[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from receipts where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Receipt[]),
    );
  }

  /**
   * Settlement of a certified bill. The receivable from the client is the
   * net_receivable (gross + output GST − retention − TDS withheld by the
   * client); with no GST/TDS it equals the plain net of retention. netAmount
   * reports that receivable; received/outstanding settle against it.
   */
  async billSettlement(ctx: Ctx, raBillId: string): Promise<{ netAmount: string; received: string; outstanding: string; receipts: Receipt[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const bill = (await client.query(`select net_receivable from ra_bills where id = $1`, [raBillId])).rows[0] as { net_receivable: string } | undefined;
      if (!bill) return undefined;
      const receipts = (await client.query(`select ${COLS} from receipts where ra_bill_id = $1 order by created_at desc`, [raBillId])).rows as Receipt[];
      const received = await this.approvedReceiptsFor(client, raBillId);
      const net = Number(bill.net_receivable);
      return { netAmount: net.toFixed(4), received: received.toFixed(4), outstanding: (net - received).toFixed(4), receipts };
    });
    if (!res) throw new NotFoundException('RA bill not found');
    return res;
  }

  /** Project-wide collection rollup: status mix, cash collected, pipeline, and method mix. */
  async analytics(ctx: Ctx, projectId: string): Promise<ReceiptAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select status, amount, method from receipts where project_id = $1`, [projectId])
        .then((r) => r.rows as { status: string; amount: string; method: string }[]),
    );
    return receiptAnalytics(rows);
  }

  async getReceipt(ctx: Ctx, id: string): Promise<Receipt> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from receipts where id = $1`, [id]).then((x) => x.rows[0] as Receipt | undefined),
    );
    if (!r) throw new NotFoundException('Receipt not found');
    return r;
  }

  async submitReceipt(ctx: Ctx, id: string, v: number): Promise<Receipt> {
    return this.transition(ctx, id, v, 'draft', 'submitted');
  }

  async approveReceipt(ctx: Ctx, id: string, v: number): Promise<Receipt> {
    const cur = await this.getReceipt(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The receipt creator cannot approve it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'approved');
  }

  async rejectReceipt(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<Receipt> {
    const cur = await this.getReceipt(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The receipt creator cannot reject it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<Receipt> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select ra_bill_id, amount, status, version from receipts where id = $1`, [id])).rows[0] as
        | { ra_bill_id: string; amount: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Receipt not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Receipt changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      // Approving a receipt recognises cash in: Σ approved receipts (incl. this)
      // may never exceed the bill's net receivable (gross + GST − retention − TDS).
      if (to === 'approved') {
        const bill = (await client.query(`select net_receivable from ra_bills where id = $1`, [cur.ra_bill_id])).rows[0] as { net_receivable: string } | undefined;
        if (!bill) throw new BadRequestException('RA bill not found');
        const approvedSoFar = await this.approvedReceiptsFor(client, cur.ra_bill_id);
        if (approvedSoFar + Number(cur.amount) > Number(bill.net_receivable) + 1e-9) {
          throw new BadRequestException('Receipt exceeds the bill’s outstanding net amount');
        }
      }

      const updated = (
        await client.query(
          `update receipts set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as Receipt | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'receipt', $1)`,
        [id, `receipt.${to}`],
      );
      return updated;
    });
  }
}
