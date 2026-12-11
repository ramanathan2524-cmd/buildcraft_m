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
import {
  CreateContractorBillDto,
  CreateContractorBillPaymentDto,
  DecideDto,
  UpdateContractorBillDto,
} from './dto/contractor-bills.dto';
import { contractorBillAnalytics, type ContractorBillAnalytics } from './contractor-bills.util';

export interface ContractorBill {
  id: string;
  project_id: string;
  vendor_id: string;
  contract_id: string | null;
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
  net_payable: string;
  status: string;
  created_by: string | null;
  certified_by: string | null;
  version: number;
  created_at: string;
}

export interface ContractorBillPayment {
  id: string;
  project_id: string;
  contractor_bill_id: string;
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

const COLS = `id, project_id, vendor_id, contract_id, number, description, period_label,
  gross_amount, retention_pct, retention_amount, net_amount,
  gst_rate, gst_treatment, cgst, sgst, igst, gst_amount,
  tds_section, tds_rate, tds_amount, net_payable, status,
  created_by, certified_by, version, created_at`;

const PAY_COLS = `id, project_id, contractor_bill_id, number, amount, method, reference,
  status, created_by, approved_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

/** Round to 4 decimals without binary-float drift (money is numeric(18,4)). */
function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

@Injectable()
export class ContractorBillsService {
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
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from contractor_bills where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `CB-${String(max + 1).padStart(4, '0')}`;
  }

  /** Revised value of the (sub)contract = original + Σ approved change orders. */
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

  /** Σ certified contractor-bill gross for a contract (optionally excluding one bill). */
  private async certifiedGrossFor(client: PoolClient, contractId: string): Promise<number> {
    return Number(
      (
        (await client.query(`select coalesce(sum(gross_amount), 0) as s from contractor_bills where contract_id = $1 and status = 'certified'`, [contractId])).rows[0] as { s: string }
      ).s,
    );
  }

  /** Derive the full stored money breakdown (retention, GST split, TDS, nets). */
  private breakdown(grossInput: number, pctInput: number, dto: { gstRate?: number; gstTreatment?: 'none' | 'intra' | 'inter'; tdsSection?: string; tdsRate?: number }) {
    const gross = round4(grossInput);
    const pct = pctInput;
    const retention = round4((gross * pct) / 100);
    const net = round4(gross - retention);
    const tax = computeTax({ amount: gross, gstRate: dto.gstRate, gstTreatment: dto.gstTreatment, tdsSection: dto.tdsSection, tdsRate: dto.tdsRate });
    const netPayable = round4(gross + tax.taxAmount - retention - tax.tdsAmount);
    return { gross, pct, retention, net, tax, netPayable };
  }

  async createBill(ctx: Ctx, projectId: string, dto: CreateContractorBillDto): Promise<ContractorBill> {
    const orgId = this.requireOrg(ctx);
    const b = this.breakdown(dto.grossAmount, dto.retentionPct ?? 0, dto);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (!(await client.query('select 1 from vendors where id = $1', [dto.vendorId])).rows.length) {
            throw new BadRequestException('Vendor (subcontractor) not found');
          }
          if (dto.contractId) {
            const c = (await client.query('select project_id from contracts where id = $1', [dto.contractId])).rows[0] as { project_id: string } | undefined;
            if (!c) throw new BadRequestException('Contract not found');
            if (c.project_id !== projectId) throw new BadRequestException('Contract belongs to a different project');
          }
          const number = await this.nextNumber(client, projectId);
          return (
            await client.query(
              `insert into contractor_bills
                 (org_id, project_id, vendor_id, contract_id, number, description, period_label,
                  gross_amount, retention_pct, retention_amount, net_amount,
                  gst_rate, gst_treatment, cgst, sgst, igst, gst_amount,
                  tds_section, tds_rate, tds_amount, net_payable, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6,
                       $7, $8, $9, $10,
                       $11, $12, $13, $14, $15, $16,
                       $17, $18, $19, $20, current_user_id())
               returning ${COLS}`,
              [
                projectId, dto.vendorId, dto.contractId ?? null, number, dto.description, dto.periodLabel ?? null,
                b.gross, b.pct, b.retention, b.net,
                b.tax.gstRate, b.tax.gstTreatment, b.tax.cgst, b.tax.sgst, b.tax.igst, b.tax.taxAmount,
                b.tax.tdsSection, b.tax.tdsRate, b.tax.tdsAmount, b.netPayable,
              ],
            )
          ).rows[0] as ContractorBill;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a contractor-bill number — please retry');
  }

  async listBills(ctx: Ctx, projectId: string): Promise<ContractorBill[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from contractor_bills where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as ContractorBill[]),
    );
  }

  /** Project-wide payable certification rollup: status mix, certified gross/payable, retention held, pipeline. */
  async analytics(ctx: Ctx, projectId: string): Promise<ContractorBillAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select status, gross_amount, retention_amount, net_payable from contractor_bills where project_id = $1`, [projectId])
        .then((r) => r.rows as { status: string; gross_amount: string; retention_amount: string; net_payable: string }[]),
    );
    return contractorBillAnalytics(rows);
  }

  /** A bill plus the (sub)contract valuation context, when it is tied to one. */
  async getBill(ctx: Ctx, id: string): Promise<{
    bill: ContractorBill;
    grossInclGst: string;
    contractRevisedValue: string | null;
    certifiedToDate: string | null;
    remainingToCertify: string | null;
  }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const bill = (await client.query(`select ${COLS} from contractor_bills where id = $1`, [id])).rows[0] as ContractorBill | undefined;
      if (!bill) return undefined;
      const grossInclGst = round4(Number(bill.gross_amount) + Number(bill.gst_amount)).toFixed(4);
      if (!bill.contract_id) {
        return { bill, grossInclGst, contractRevisedValue: null, certifiedToDate: null, remainingToCertify: null };
      }
      const revised = await this.revisedValue(client, bill.contract_id);
      const certified = await this.certifiedGrossFor(client, bill.contract_id);
      return {
        bill,
        grossInclGst,
        contractRevisedValue: revised.toFixed(4),
        certifiedToDate: certified.toFixed(4),
        remainingToCertify: (revised - certified).toFixed(4),
      };
    });
    if (!res) throw new NotFoundException('Contractor bill not found');
    return res;
  }

  async updateBill(ctx: Ctx, id: string, dto: UpdateContractorBillDto, expectedVersion: number): Promise<ContractorBill> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query(
          `select status, version, gross_amount, retention_pct, gst_rate, gst_treatment, tds_section, tds_rate from contractor_bills where id = $1`,
          [id],
        )
      ).rows[0] as
        | {
            status: string; version: number; gross_amount: string; retention_pct: string;
            gst_rate: string; gst_treatment: 'none' | 'intra' | 'inter'; tds_section: string | null; tds_rate: string;
          }
        | undefined;
      if (!cur) throw new NotFoundException('Contractor bill not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Contractor bill changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft contractor bills can be edited');
      const b = this.breakdown(dto.grossAmount ?? Number(cur.gross_amount), dto.retentionPct ?? Number(cur.retention_pct), {
        gstRate: dto.gstRate ?? Number(cur.gst_rate),
        gstTreatment: dto.gstTreatment ?? cur.gst_treatment,
        tdsSection: dto.tdsSection ?? cur.tds_section ?? undefined,
        tdsRate: dto.tdsRate ?? Number(cur.tds_rate),
      });
      const updated = (
        await client.query(
          `update contractor_bills set
             description = coalesce($2, description),
             period_label = coalesce($3, period_label),
             gross_amount = $4, retention_pct = $5, retention_amount = $6, net_amount = $7,
             gst_rate = $8, gst_treatment = $9, cgst = $10, sgst = $11, igst = $12, gst_amount = $13,
             tds_section = $14, tds_rate = $15, tds_amount = $16, net_payable = $17,
             version = version + 1
           where id = $1 and version = $18 returning ${COLS}`,
          [
            id, dto.description ?? null, dto.periodLabel ?? null,
            b.gross, b.pct, b.retention, b.net,
            b.tax.gstRate, b.tax.gstTreatment, b.tax.cgst, b.tax.sgst, b.tax.igst, b.tax.taxAmount,
            b.tax.tdsSection, b.tax.tdsRate, b.tax.tdsAmount, b.netPayable, expectedVersion,
          ],
        )
      ).rows[0] as ContractorBill | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async submitBill(ctx: Ctx, id: string, v: number): Promise<ContractorBill> {
    return this.transition(ctx, id, v, 'draft', 'submitted');
  }

  async certifyBill(ctx: Ctx, id: string, v: number): Promise<ContractorBill> {
    const bill = (await this.getBill(ctx, id)).bill;
    if (bill.created_by === ctx.userId) throw new ForbiddenException('The bill preparer cannot certify it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'certified');
  }

  async rejectBill(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<ContractorBill> {
    const bill = (await this.getBill(ctx, id)).bill;
    if (bill.created_by === ctx.userId) throw new ForbiddenException('The bill preparer cannot reject it (maker-checker)');
    return this.transition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<ContractorBill> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select contract_id, gross_amount, status, version from contractor_bills where id = $1`, [id])).rows[0] as
        | { contract_id: string | null; gross_amount: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Contractor bill not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Contractor bill changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      // Certifying commits the gross: when tied to a subcontract, Σ certified
      // gross (incl. this) may never exceed the contract's revised value.
      if (to === 'certified' && cur.contract_id) {
        const revised = await this.revisedValue(client, cur.contract_id);
        const certifiedSoFar = await this.certifiedGrossFor(client, cur.contract_id);
        if (certifiedSoFar + Number(cur.gross_amount) > revised + 1e-9) {
          throw new BadRequestException('Contractor bill exceeds the remaining (revised) subcontract value');
        }
      }

      const updated = (
        await client.query(
          `update contractor_bills set status = $2,
             certified_by = case when $2 = 'certified' then current_user_id() else certified_by end,
             certified_at = case when $2 = 'certified' then now() else certified_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as ContractorBill | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'contractor_bill', $1)`,
        [id, `contractor_bill.${to}`],
      );
      return updated;
    });
  }

  // --- Payments (cash-out against a certified contractor bill) -------------
  private async nextPayNumber(client: PoolClient, projectId: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from contractor_bill_payments where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `CBP-${String(max + 1).padStart(4, '0')}`;
  }

  private async approvedPaidFor(client: PoolClient, billId: string): Promise<number> {
    return Number(
      (
        (await client.query(`select coalesce(sum(amount), 0) as s from contractor_bill_payments where contractor_bill_id = $1 and status = 'approved'`, [billId])).rows[0] as { s: string }
      ).s,
    );
  }

  async createPayment(ctx: Ctx, billId: string, dto: CreateContractorBillPaymentDto): Promise<ContractorBillPayment> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const bill = (await client.query(`select project_id, status from contractor_bills where id = $1`, [billId])).rows[0] as
            | { project_id: string; status: string }
            | undefined;
          if (!bill) throw new BadRequestException('Contractor bill not found');
          if (!(await this.isProjectMember(client, bill.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (bill.status !== 'certified') throw new BadRequestException('Payments can only be recorded against a certified contractor bill');
          const number = await this.nextPayNumber(client, bill.project_id);
          return (
            await client.query(
              `insert into contractor_bill_payments (org_id, project_id, contractor_bill_id, number, amount, method, reference, paid_on, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id()) returning ${PAY_COLS}`,
              [bill.project_id, billId, number, dto.amount, dto.method ?? 'bank', dto.reference ?? null, dto.paidOn ?? null],
            )
          ).rows[0] as ContractorBillPayment;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a payment number — please retry');
  }

  async listPayments(ctx: Ctx, projectId: string): Promise<ContractorBillPayment[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${PAY_COLS} from contractor_bill_payments where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as ContractorBillPayment[]),
    );
  }

  /** Settlement of a certified bill: net payable, paid (approved), outstanding. */
  async billSettlement(ctx: Ctx, billId: string): Promise<{ netPayable: string; paid: string; outstanding: string; payments: ContractorBillPayment[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const bill = (await client.query(`select net_payable from contractor_bills where id = $1`, [billId])).rows[0] as { net_payable: string } | undefined;
      if (!bill) return undefined;
      const payments = (await client.query(`select ${PAY_COLS} from contractor_bill_payments where contractor_bill_id = $1 order by created_at desc`, [billId])).rows as ContractorBillPayment[];
      const paid = await this.approvedPaidFor(client, billId);
      const net = Number(bill.net_payable);
      return { netPayable: net.toFixed(4), paid: paid.toFixed(4), outstanding: (net - paid).toFixed(4), payments };
    });
    if (!res) throw new NotFoundException('Contractor bill not found');
    return res;
  }

  async getPayment(ctx: Ctx, id: string): Promise<ContractorBillPayment> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${PAY_COLS} from contractor_bill_payments where id = $1`, [id]).then((x) => x.rows[0] as ContractorBillPayment | undefined),
    );
    if (!r) throw new NotFoundException('Payment not found');
    return r;
  }

  async submitPayment(ctx: Ctx, id: string, v: number): Promise<ContractorBillPayment> {
    return this.paymentTransition(ctx, id, v, 'draft', 'submitted');
  }

  async approvePayment(ctx: Ctx, id: string, v: number): Promise<ContractorBillPayment> {
    const cur = await this.getPayment(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The payment creator cannot approve it (maker-checker)');
    return this.paymentTransition(ctx, id, v, 'submitted', 'approved');
  }

  async rejectPayment(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<ContractorBillPayment> {
    const cur = await this.getPayment(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The payment creator cannot reject it (maker-checker)');
    return this.paymentTransition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async paymentTransition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<ContractorBillPayment> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select contractor_bill_id, amount, status, version from contractor_bill_payments where id = $1`, [id])).rows[0] as
        | { contractor_bill_id: string; amount: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Payment not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Payment changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      // Approving a payment moves money: Σ approved payments (incl. this) may
      // never exceed the bill's net payable.
      if (to === 'approved') {
        const bill = (await client.query(`select net_payable from contractor_bills where id = $1`, [cur.contractor_bill_id])).rows[0] as { net_payable: string } | undefined;
        if (!bill) throw new BadRequestException('Contractor bill not found');
        const approvedSoFar = await this.approvedPaidFor(client, cur.contractor_bill_id);
        if (approvedSoFar + Number(cur.amount) > Number(bill.net_payable) + 1e-9) {
          throw new BadRequestException('Payment exceeds the bill’s outstanding net payable');
        }
      }

      const updated = (
        await client.query(
          `update contractor_bill_payments set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${PAY_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as ContractorBillPayment | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'contractor_bill_payment', $1)`,
        [id, `contractor_bill_payment.${to}`],
      );
      return updated;
    });
  }
}
