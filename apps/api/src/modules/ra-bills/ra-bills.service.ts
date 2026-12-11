import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { computeTax } from '../../common/finance/tax';
import { CreateRaBillDto, DecideDto, UpdateRaBillDto } from './dto/ra-bills.dto';
import { raBillAnalytics, type RaBillAnalytics, type RaBillRow } from './ra-bills.util';

export interface RaBill {
  id: string;
  project_id: string;
  contract_id: string;
  number: string;
  description: string;
  period_label: string | null;
  gross_amount: string;
  retention_pct: string;
  retention_amount: string;
  net_amount: string;
  gst_rate: string;
  gst_treatment: string;
  cgst: string;
  sgst: string;
  igst: string;
  gst_amount: string;
  tds_section: string | null;
  tds_rate: string;
  tds_amount: string;
  net_receivable: string;
  status: string;
  created_by: string | null;
  certified_by: string | null;
  version: number;
  created_at: string;
}

const COLS = `id, project_id, contract_id, number, description, period_label,
  gross_amount, retention_pct, retention_amount, net_amount,
  gst_rate, gst_treatment, cgst, sgst, igst, gst_amount,
  tds_section, tds_rate, tds_amount, net_receivable, status,
  created_by, certified_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

/** Round to 4 decimals without binary-float drift (money is numeric(18,4)). */
function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

@Injectable()
export class RaBillsService {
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

  private async nextNumber(client: PoolClient, contractId: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from ra_bills where contract_id = $1`,
          [contractId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `RA-${String(max + 1).padStart(4, '0')}`;
  }

  /** Revised value of a contract = original + Σ approved change orders. */
  private async revisedValue(client: PoolClient, contractId: string): Promise<number> {
    const c = (await client.query('select original_value from contracts where id = $1', [contractId])).rows[0] as { original_value: string } | undefined;
    if (!c) throw new NotFoundException('Contract not found');
    const adj = Number(
      (
        (await client.query(`select coalesce(sum(amount), 0) as s from change_orders where contract_id = $1 and status = 'approved'`, [contractId])).rows[0] as { s: string }
      ).s,
    );
    return Number(c.original_value) + adj;
  }

  /** Derive the full stored money breakdown (retention, GST split, TDS, nets). */
  private breakdown(grossInput: number, pctInput: number, dto: { gstRate?: number; gstTreatment?: 'none' | 'intra' | 'inter'; tdsSection?: string; tdsRate?: number }) {
    const gross = round4(grossInput);
    const pct = pctInput;
    const retention = round4((gross * pct) / 100);
    const net = round4(gross - retention);
    const tax = computeTax({ amount: gross, gstRate: dto.gstRate, gstTreatment: dto.gstTreatment, tdsSection: dto.tdsSection, tdsRate: dto.tdsRate });
    const netReceivable = round4(gross + tax.taxAmount - retention - tax.tdsAmount);
    return { gross, pct, retention, net, tax, netReceivable };
  }

  async createRaBill(ctx: Ctx, contractId: string, dto: CreateRaBillDto): Promise<RaBill> {
    const orgId = this.requireOrg(ctx);
    const b = this.breakdown(dto.grossAmount, dto.retentionPct ?? 0, dto);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const contract = (await client.query('select project_id, status from contracts where id = $1', [contractId])).rows[0] as
            | { project_id: string; status: string }
            | undefined;
          if (!contract) throw new NotFoundException('Contract not found');
          if (!(await this.isProjectMember(client, contract.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (contract.status !== 'active') throw new BadRequestException('RA bills can only be raised against an active contract');
          const number = await this.nextNumber(client, contractId);
          return (
            await client.query(
              `insert into ra_bills
                 (org_id, project_id, contract_id, number, description, period_label,
                  gross_amount, retention_pct, retention_amount, net_amount,
                  gst_rate, gst_treatment, cgst, sgst, igst, gst_amount,
                  tds_section, tds_rate, tds_amount, net_receivable, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5,
                       $6, $7, $8, $9,
                       $10, $11, $12, $13, $14, $15,
                       $16, $17, $18, $19, current_user_id())
               returning ${COLS}`,
              [
                contract.project_id, contractId, number, dto.description, dto.periodLabel ?? null,
                b.gross, b.pct, b.retention, b.net,
                b.tax.gstRate, b.tax.gstTreatment, b.tax.cgst, b.tax.sgst, b.tax.igst, b.tax.taxAmount,
                b.tax.tdsSection, b.tax.tdsRate, b.tax.tdsAmount, b.netReceivable,
              ],
            )
          ).rows[0] as RaBill;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an RA bill number — please retry');
  }

  async listRaBills(ctx: Ctx, projectId: string): Promise<RaBill[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from ra_bills where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as RaBill[]),
    );
  }

  /**
   * RA-bill certification rollup for one project: status mix and the certified /
   * submitted / draft value buckets plus the net receivable certified and the
   * retention held on certified bills.
   */
  async analytics(ctx: Ctx, projectId: string): Promise<RaBillAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select status, gross_amount, retention_amount, net_receivable
             from ra_bills where project_id = $1`,
          [projectId],
        )
        .then((r) => r.rows as RaBillRow[]),
    );
    return raBillAnalytics(rows);
  }

  /** A bill plus the contract valuation context it was billed against. */
  async getRaBill(ctx: Ctx, id: string): Promise<{
    bill: RaBill;
    taxInvoiceValue: string;
    contractRevisedValue: string;
    certifiedToDate: string;
    remainingToCertify: string;
  }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const bill = (await client.query(`select ${COLS} from ra_bills where id = $1`, [id])).rows[0] as RaBill | undefined;
      if (!bill) return undefined;
      const revised = await this.revisedValue(client, bill.contract_id);
      const certified = Number(
        (
          (await client.query(`select coalesce(sum(gross_amount), 0) as s from ra_bills where contract_id = $1 and status = 'certified'`, [bill.contract_id])).rows[0] as { s: string }
        ).s,
      );
      // Tax-invoice value = gross work value + output GST charged to the client.
      const taxInvoiceValue = round4(Number(bill.gross_amount) + Number(bill.gst_amount));
      return {
        bill,
        taxInvoiceValue: taxInvoiceValue.toFixed(4),
        contractRevisedValue: revised.toFixed(4),
        certifiedToDate: certified.toFixed(4),
        remainingToCertify: (revised - certified).toFixed(4),
      };
    });
    if (!res) throw new NotFoundException('RA bill not found');
    return res;
  }

  async updateRaBill(ctx: Ctx, id: string, dto: UpdateRaBillDto, expectedVersion: number): Promise<RaBill> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query(
          `select status, version, gross_amount, retention_pct, gst_rate, gst_treatment, tds_section, tds_rate from ra_bills where id = $1`,
          [id],
        )
      ).rows[0] as
        | {
            status: string; version: number; gross_amount: string; retention_pct: string;
            gst_rate: string; gst_treatment: 'none' | 'intra' | 'inter'; tds_section: string | null; tds_rate: string;
          }
        | undefined;
      if (!cur) throw new NotFoundException('RA bill not found');
      if (cur.version !== expectedVersion) throw new ConflictException('RA bill changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft RA bills can be edited');
      const b = this.breakdown(dto.grossAmount ?? Number(cur.gross_amount), dto.retentionPct ?? Number(cur.retention_pct), {
        gstRate: dto.gstRate ?? Number(cur.gst_rate),
        gstTreatment: dto.gstTreatment ?? cur.gst_treatment,
        tdsSection: dto.tdsSection ?? cur.tds_section ?? undefined,
        tdsRate: dto.tdsRate ?? Number(cur.tds_rate),
      });
      const updated = (
        await client.query(
          `update ra_bills set
             description = coalesce($2, description),
             period_label = coalesce($3, period_label),
             gross_amount = $4, retention_pct = $5, retention_amount = $6, net_amount = $7,
             gst_rate = $8, gst_treatment = $9, cgst = $10, sgst = $11, igst = $12, gst_amount = $13,
             tds_section = $14, tds_rate = $15, tds_amount = $16, net_receivable = $17,
             version = version + 1
           where id = $1 and version = $18 returning ${COLS}`,
          [
            id, dto.description ?? null, dto.periodLabel ?? null,
            b.gross, b.pct, b.retention, b.net,
            b.tax.gstRate, b.tax.gstTreatment, b.tax.cgst, b.tax.sgst, b.tax.igst, b.tax.taxAmount,
            b.tax.tdsSection, b.tax.tdsRate, b.tax.tdsAmount, b.netReceivable, expectedVersion,
          ],
        )
      ).rows[0] as RaBill | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async submitRaBill(ctx: Ctx, id: string, v: number): Promise<RaBill> {
    return this.transition(ctx, id, v, 'draft', 'submitted');
  }

  async certifyRaBill(ctx: Ctx, id: string, v: number): Promise<RaBill> {
    const bill = (await this.getRaBill(ctx, id)).bill;
    if (bill.created_by === ctx.userId) throw new ForbiddenException('The bill preparer cannot certify it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'certified');
  }

  async rejectRaBill(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<RaBill> {
    const bill = (await this.getRaBill(ctx, id)).bill;
    if (bill.created_by === ctx.userId) throw new ForbiddenException('The bill preparer cannot reject it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<RaBill> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select contract_id, gross_amount, status, version from ra_bills where id = $1`, [id])).rows[0] as
        | { contract_id: string; gross_amount: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('RA bill not found');
      if (cur.version !== expectedVersion) throw new ConflictException('RA bill changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      // Certifying a bill commits its gross: Σ certified gross (incl. this) may
      // never exceed the revised contract value.
      if (to === 'certified') {
        const revised = await this.revisedValue(client, cur.contract_id);
        const certifiedSoFar = Number(
          (
            (await client.query(`select coalesce(sum(gross_amount), 0) as s from ra_bills where contract_id = $1 and status = 'certified'`, [cur.contract_id])).rows[0] as { s: string }
          ).s,
        );
        if (certifiedSoFar + Number(cur.gross_amount) > revised + 1e-9) {
          throw new BadRequestException('RA bill exceeds the remaining (revised) contract value');
        }
      }

      const updated = (
        await client.query(
          `update ra_bills set status = $2,
             certified_by = case when $2 = 'certified' then current_user_id() else certified_by end,
             certified_at = case when $2 = 'certified' then now() else certified_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as RaBill | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'ra_bill', $1)`,
        [id, `ra_bill.${to}`],
      );
      return updated;
    });
  }
}
