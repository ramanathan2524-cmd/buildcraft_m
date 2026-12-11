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
  CreateInvoiceDto,
  CreatePaymentDto,
  DecideDto,
  UpdateInvoiceDto,
} from './dto/billing.dto';
import { invoiceAging, type InvoiceAging, type InvoiceAgingRow } from './billing.util';

export interface Invoice {
  id: string;
  project_id: string;
  vendor_id: string;
  po_id: string | null;
  number: string;
  vendor_ref: string | null;
  description: string;
  amount: string;
  tax_amount: string;
  gst_rate: string;
  gst_treatment: string;
  cgst: string;
  sgst: string;
  igst: string;
  tds_section: string | null;
  tds_rate: string;
  tds_amount: string;
  status: string;
  created_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
}

export interface Payment {
  id: string;
  project_id: string;
  invoice_id: string;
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

const INV_COLS = `id, project_id, vendor_id, po_id, number, vendor_ref, description,
  amount, tax_amount, gst_rate, gst_treatment, cgst, sgst, igst,
  tds_section, tds_rate, tds_amount, status, created_by, approved_by, version, created_at`;
const PAY_COLS = `id, project_id, invoice_id, number, amount, method, reference,
  status, created_by, approved_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class BillingService {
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

  /** Allocate the next PREFIX-NNNN number for a table, scoped to the project. */
  private async nextNumber(client: PoolClient, table: 'vendor_invoices' | 'payments', prefix: string, projectId: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from ${table} where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `${prefix}-${String(max + 1).padStart(4, '0')}`;
  }

  // --- Invoices ------------------------------------------------------------
  async createInvoice(ctx: Ctx, dto: CreateInvoiceDto): Promise<Invoice> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (!(await client.query('select 1 from vendors where id = $1', [dto.vendorId])).rows.length) {
            throw new BadRequestException('Vendor not found');
          }
          if (dto.poId) {
            const po = (await client.query('select project_id from purchase_orders where id = $1', [dto.poId])).rows[0] as
              | { project_id: string }
              | undefined;
            if (!po) throw new BadRequestException('Purchase order not found');
            if (po.project_id !== dto.projectId) throw new BadRequestException('Purchase order belongs to a different project');
          }
          const number = await this.nextNumber(client, 'vendor_invoices', 'INV', dto.projectId);
          const tax = computeTax({
            amount: dto.amount,
            taxAmount: dto.taxAmount,
            gstRate: dto.gstRate,
            gstTreatment: dto.gstTreatment,
            tdsSection: dto.tdsSection,
            tdsRate: dto.tdsRate,
          });
          return (
            await client.query(
              `insert into vendor_invoices
                 (org_id, project_id, vendor_id, po_id, number, vendor_ref, description, amount,
                  tax_amount, gst_rate, gst_treatment, cgst, sgst, igst, tds_section, tds_rate, tds_amount,
                  invoice_date, due_date, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6, $7,
                       $8, $9, $10, $11, $12, $13, $14, $15, $16,
                       $17, $18, current_user_id())
               returning ${INV_COLS}`,
              [
                dto.projectId, dto.vendorId, dto.poId ?? null, number, dto.vendorRef ?? null,
                dto.description, dto.amount,
                tax.taxAmount, tax.gstRate, tax.gstTreatment, tax.cgst, tax.sgst, tax.igst,
                tax.tdsSection, tax.tdsRate, tax.tdsAmount,
                dto.invoiceDate ?? null, dto.dueDate ?? null,
              ],
            )
          ).rows[0] as Invoice;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an invoice number — please retry');
  }

  async listInvoices(ctx: Ctx, projectId: string): Promise<Invoice[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${INV_COLS} from vendor_invoices where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Invoice[]),
    );
  }

  /**
   * Accounts-payable aging: of the approved vendor invoices, how much is still
   * outstanding (net − approved payments) and how it ages past due. Org-wide
   * when projectId is omitted, otherwise scoped to that project.
   */
  async aging(ctx: Ctx, projectId?: string): Promise<InvoiceAging> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select i.status, i.amount, i.tax_amount, i.tds_amount, to_char(i.due_date, 'YYYY-MM-DD') as due_date,
                  coalesce((select sum(p.amount) from payments p
                              where p.invoice_id = i.id and p.status = 'approved'), 0) as paid
             from vendor_invoices i
            ${projectId ? 'where i.project_id = $1' : ''}`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as InvoiceAgingRow[]),
    );
    return invoiceAging(rows, new Date().toISOString());
  }

  /**
   * Invoice with its payments and settlement summary (approved payments only).
   * gross = amount + GST; tds is withheld from the vendor; netPayable is what
   * the vendor is actually owed (gross − TDS), and settlement is against it.
   */
  async getInvoice(
    ctx: Ctx,
    id: string,
  ): Promise<{ invoice: Invoice; payments: Payment[]; gross: string; tds: string; netPayable: string; paid: string; outstanding: string }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const invoice = (await client.query(`select ${INV_COLS} from vendor_invoices where id = $1`, [id])).rows[0] as Invoice | undefined;
      if (!invoice) return undefined;
      const payments = (await client.query(`select ${PAY_COLS} from payments where invoice_id = $1 order by created_at desc`, [id])).rows as Payment[];
      const paid = (
        (await client.query(`select coalesce(sum(amount), 0)::text as s from payments where invoice_id = $1 and status = 'approved'`, [id])).rows[0] as { s: string }
      ).s;
      const gross = Number(invoice.amount) + Number(invoice.tax_amount);
      const netPayable = gross - Number(invoice.tds_amount);
      const outstanding = (netPayable - Number(paid)).toFixed(4);
      return {
        invoice,
        payments,
        gross: gross.toFixed(4),
        tds: Number(invoice.tds_amount).toFixed(4),
        netPayable: netPayable.toFixed(4),
        paid,
        outstanding,
      };
    });
    if (!res) throw new NotFoundException('Invoice not found');
    return res;
  }

  async updateInvoice(ctx: Ctx, id: string, dto: UpdateInvoiceDto, expectedVersion: number): Promise<Invoice> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query(
          `select status, version, amount, tax_amount, gst_rate, gst_treatment, tds_section, tds_rate from vendor_invoices where id = $1`,
          [id],
        )
      ).rows[0] as
        | {
            status: string;
            version: number;
            amount: string;
            tax_amount: string;
            gst_rate: string;
            gst_treatment: 'none' | 'intra' | 'inter';
            tds_section: string | null;
            tds_rate: string;
          }
        | undefined;
      if (!cur) throw new NotFoundException('Invoice not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Invoice changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft invoices can be edited');

      // Recompute the whole tax breakdown from the merged inputs so the stored
      // GST split and TDS stay consistent with any changed amount/rate.
      const amount = dto.amount ?? Number(cur.amount);
      const tax = computeTax({
        amount,
        taxAmount: dto.taxAmount ?? Number(cur.tax_amount),
        gstRate: dto.gstRate ?? Number(cur.gst_rate),
        gstTreatment: dto.gstTreatment ?? cur.gst_treatment,
        tdsSection: dto.tdsSection ?? cur.tds_section,
        tdsRate: dto.tdsRate ?? Number(cur.tds_rate),
      });

      const updated = (
        await client.query(
          `update vendor_invoices set
             description = coalesce($2, description),
             amount = $3,
             tax_amount = $4, gst_rate = $5, gst_treatment = $6, cgst = $7, sgst = $8, igst = $9,
             tds_section = $10, tds_rate = $11, tds_amount = $12,
             vendor_ref = coalesce($13, vendor_ref),
             due_date = coalesce($14, due_date),
             version = version + 1
           where id = $1 and version = $15 returning ${INV_COLS}`,
          [
            id, dto.description ?? null, amount,
            tax.taxAmount, tax.gstRate, tax.gstTreatment, tax.cgst, tax.sgst, tax.igst,
            tax.tdsSection, tax.tdsRate, tax.tdsAmount,
            dto.vendorRef ?? null, dto.dueDate ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Invoice | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async submitInvoice(ctx: Ctx, id: string, v: number): Promise<Invoice> {
    return this.invoiceTransition(ctx, id, v, 'draft', 'submitted');
  }

  async approveInvoice(ctx: Ctx, id: string, v: number): Promise<Invoice> {
    const cur = (await this.getInvoice(ctx, id)).invoice;
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The invoice creator cannot approve it (maker-checker)');
    return this.invoiceTransition(ctx, id, v, 'submitted', 'approved');
  }

  async rejectInvoice(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<Invoice> {
    const cur = (await this.getInvoice(ctx, id)).invoice;
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The invoice creator cannot reject it (maker-checker)');
    return this.invoiceTransition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async invoiceTransition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<Invoice> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from vendor_invoices where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Invoice not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Invoice changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      const updated = (
        await client.query(
          `update vendor_invoices set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${INV_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as Invoice | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'vendor_invoice', $1)`,
        [id, `invoice.${to}`],
      );
      return updated;
    });
  }

  // --- Payments ------------------------------------------------------------
  async createPayment(ctx: Ctx, dto: CreatePaymentDto): Promise<Payment> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const inv = (await client.query(`select id, project_id, status, amount, tax_amount from vendor_invoices where id = $1`, [dto.invoiceId])).rows[0] as
            | { id: string; project_id: string; status: string; amount: string; tax_amount: string }
            | undefined;
          if (!inv) throw new BadRequestException('Invoice not found');
          if (!(await this.isProjectMember(client, inv.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (inv.status !== 'approved') throw new BadRequestException('Payments can only be recorded against an approved invoice');
          const number = await this.nextNumber(client, 'payments', 'PAY', inv.project_id);
          return (
            await client.query(
              `insert into payments (org_id, project_id, invoice_id, number, amount, method, reference, paid_on, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id()) returning ${PAY_COLS}`,
              [inv.project_id, dto.invoiceId, number, dto.amount, dto.method ?? 'bank', dto.reference ?? null, dto.paidOn ?? null],
            )
          ).rows[0] as Payment;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a payment number — please retry');
  }

  async listPayments(ctx: Ctx, projectId: string): Promise<Payment[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${PAY_COLS} from payments where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Payment[]),
    );
  }

  async getPayment(ctx: Ctx, id: string): Promise<Payment> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${PAY_COLS} from payments where id = $1`, [id]).then((x) => x.rows[0] as Payment | undefined),
    );
    if (!r) throw new NotFoundException('Payment not found');
    return r;
  }

  async submitPayment(ctx: Ctx, id: string, v: number): Promise<Payment> {
    return this.paymentTransition(ctx, id, v, 'draft', 'submitted');
  }

  async approvePayment(ctx: Ctx, id: string, v: number): Promise<Payment> {
    const cur = await this.getPayment(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The payment creator cannot approve it (maker-checker)');
    return this.paymentTransition(ctx, id, v, 'submitted', 'approved');
  }

  async rejectPayment(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<Payment> {
    const cur = await this.getPayment(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The payment creator cannot reject it (maker-checker)');
    return this.paymentTransition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async paymentTransition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<Payment> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select invoice_id, amount, status, version from payments where id = $1`, [id])).rows[0] as
        | { invoice_id: string; amount: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Payment not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Payment changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      // Approving a payment moves money: enforce that approved payments never
      // exceed the invoice total (amount + tax).
      if (to === 'approved') {
        const inv = (await client.query(`select amount, tax_amount, tds_amount from vendor_invoices where id = $1`, [cur.invoice_id])).rows[0] as
          | { amount: string; tax_amount: string; tds_amount: string }
          | undefined;
        if (!inv) throw new BadRequestException('Invoice not found');
        const approvedSoFar = Number(
          (
            (await client.query(`select coalesce(sum(amount), 0) as s from payments where invoice_id = $1 and status = 'approved'`, [cur.invoice_id])).rows[0] as { s: string }
          ).s,
        );
        // The vendor is paid the net (gross − TDS withheld), not the gross.
        const netPayable = Number(inv.amount) + Number(inv.tax_amount) - Number(inv.tds_amount);
        if (approvedSoFar + Number(cur.amount) > netPayable + 1e-9) {
          throw new BadRequestException('Payment exceeds the invoice outstanding balance');
        }
      }

      const updated = (
        await client.query(
          `update payments set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${PAY_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as Payment | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'payment', $1)`,
        [id, `payment.${to}`],
      );
      return updated;
    });
  }

  // --- Tax rollup ----------------------------------------------------------
  /**
   * Per-project GST/TDS summary over APPROVED invoices only: input GST credit
   * (with the CGST/SGST/IGST split), TDS withheld grouped by section (the basis
   * of the TDS remittance to the government), and taxable/gross/net totals.
   */
  async taxSummary(
    ctx: Ctx,
    projectId: string,
  ): Promise<{
    projectId: string;
    taxable: string;
    gstInput: { cgst: string; sgst: string; igst: string; total: string };
    tdsBySection: Array<{ section: string; base: string; amount: string }>;
    tdsTotal: string;
    gross: string;
    netPayable: string;
  }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const agg = (
        await client.query(
          `select
             coalesce(sum(amount), 0)::text      as taxable,
             coalesce(sum(cgst), 0)::text        as cgst,
             coalesce(sum(sgst), 0)::text        as sgst,
             coalesce(sum(igst), 0)::text        as igst,
             coalesce(sum(tax_amount), 0)::text  as gst_total,
             coalesce(sum(tds_amount), 0)::text  as tds_total,
             coalesce(sum(amount + tax_amount), 0)::text              as gross,
             coalesce(sum(amount + tax_amount - tds_amount), 0)::text as net
           from vendor_invoices
           where project_id = $1 and status = 'approved'`,
          [projectId],
        )
      ).rows[0] as {
        taxable: string; cgst: string; sgst: string; igst: string;
        gst_total: string; tds_total: string; gross: string; net: string;
      };
      const bySection = (
        await client.query(
          `select coalesce(tds_section, 'unspecified') as section,
                  sum(amount)::text     as base,
                  sum(tds_amount)::text as amount
             from vendor_invoices
            where project_id = $1 and status = 'approved' and tds_amount > 0
            group by coalesce(tds_section, 'unspecified')
            order by section`,
          [projectId],
        )
      ).rows as Array<{ section: string; base: string; amount: string }>;
      return {
        projectId,
        taxable: agg.taxable,
        gstInput: { cgst: agg.cgst, sgst: agg.sgst, igst: agg.igst, total: agg.gst_total },
        tdsBySection: bySection,
        tdsTotal: agg.tds_total,
        gross: agg.gross,
        netPayable: agg.net,
      };
    });
  }
}
