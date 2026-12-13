import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { ReconcileInvoiceDto } from './dto/reconciliation.dto';
import { reconciliationAnalytics, type ReconciliationAnalytics } from './reconciliation.util';

/** The live three-way comparison, derived from PO items / goods receipts. */
export interface MatchComputation {
  po_id: string;
  po_number: string;
  ordered_amount: string;
  received_amount: string;
  invoiced_amount: string;
  this_invoice_amount: string;
  other_invoiced_amount: string;
  ordered_variance: string;
  received_variance: string;
  vendor_matches: boolean;
  result: 'matched' | 'over_ordered' | 'over_received' | 'under_billed';
}

export interface Reconciliation {
  id: string;
  invoice_id: string;
  po_id: string;
  ordered_amount: string;
  received_amount: string;
  invoiced_amount: string;
  this_invoice_amount: string;
  ordered_variance: string;
  received_variance: string;
  tolerance: string;
  result: string;
  decision: string;
  note: string | null;
  version: number;
  created_at: string;
}

interface InvoiceRow {
  id: string;
  project_id: string;
  vendor_id: string;
  po_id: string | null;
  number: string;
  amount: string;
  created_by: string | null;
}

const RECON_COLS = `id, invoice_id, po_id, ordered_amount, received_amount, invoiced_amount,
  this_invoice_amount, ordered_variance, received_variance, tolerance, result, decision, note,
  version, created_at`;

const round4 = (n: number): number => Math.round((n + Number.EPSILON) * 1e4) / 1e4;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ReconciliationService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async loadInvoice(client: PoolClient, invoiceId: string): Promise<InvoiceRow> {
    const inv = (
      await client.query(
        'select id, project_id, vendor_id, po_id, number, amount, created_by from vendor_invoices where id = $1',
        [invoiceId],
      )
    ).rows[0] as InvoiceRow | undefined;
    if (!inv) throw new NotFoundException('Invoice not found');
    return inv;
  }

  /** Compute the three-way match for an invoice from live PO/GRN data. */
  private async compute(client: PoolClient, inv: InvoiceRow, tolerance: number): Promise<MatchComputation> {
    if (!inv.po_id) throw new BadRequestException('Invoice is not linked to a purchase order — nothing to reconcile');
    const po = (await client.query('select number, project_id, vendor_id from purchase_orders where id = $1', [inv.po_id])).rows[0] as
      | { number: string; project_id: string; vendor_id: string | null }
      | undefined;
    if (!po) throw new BadRequestException('Linked purchase order not found');
    if (po.project_id !== inv.project_id) throw new BadRequestException('Invoice and purchase order belong to different projects');

    const totals = (
      await client.query(
        `select coalesce(sum(quantity * unit_price), 0)     as ordered,
                coalesce(sum(received_qty * unit_price), 0)  as received
           from purchase_order_items where po_id = $1`,
        [inv.po_id],
      )
    ).rows[0] as { ordered: string; received: string };

    // Other committed invoices already billed to this PO (drafts/rejected excluded).
    const other = (
      await client.query(
        `select coalesce(sum(amount), 0) as s from vendor_invoices
           where po_id = $1 and id <> $2 and status in ('submitted','approved')`,
        [inv.po_id, inv.id],
      )
    ).rows[0] as { s: string };

    const ordered = round4(Number(totals.ordered));
    const received = round4(Number(totals.received));
    const thisAmount = round4(Number(inv.amount));
    const otherInvoiced = round4(Number(other.s));
    const invoiced = round4(otherInvoiced + thisAmount);
    const orderedVariance = round4(invoiced - ordered);
    const receivedVariance = round4(invoiced - received);

    let result: MatchComputation['result'];
    if (invoiced > ordered + tolerance) result = 'over_ordered';
    else if (invoiced > received + tolerance) result = 'over_received';
    else if (invoiced < received - tolerance) result = 'under_billed';
    else result = 'matched';

    return {
      po_id: inv.po_id,
      po_number: po.number,
      ordered_amount: ordered.toFixed(4),
      received_amount: received.toFixed(4),
      invoiced_amount: invoiced.toFixed(4),
      this_invoice_amount: thisAmount.toFixed(4),
      other_invoiced_amount: otherInvoiced.toFixed(4),
      ordered_variance: orderedVariance.toFixed(4),
      received_variance: receivedVariance.toFixed(4),
      vendor_matches: po.vendor_id === inv.vendor_id,
      result,
    };
  }

  /** The reconciliation view: the live computation plus any stored decision. */
  async view(
    ctx: Ctx,
    invoiceId: string,
  ): Promise<{ invoice: { id: string; number: string }; computed: MatchComputation; reconciliation: Reconciliation | null }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const inv = await this.loadInvoice(client, invoiceId);
      const stored = (await client.query(`select ${RECON_COLS} from invoice_reconciliations where invoice_id = $1`, [invoiceId])).rows[0] as
        | Reconciliation
        | undefined;
      const tolerance = stored ? Number(stored.tolerance) : 0;
      const computed = await this.compute(client, inv, tolerance);
      return { invoice: { id: inv.id, number: inv.number }, computed, reconciliation: stored ?? null };
    });
  }

  async list(ctx: Ctx, projectId: string): Promise<Reconciliation[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${RECON_COLS} from invoice_reconciliations where project_id = $1 order by created_at desc`, [projectId])
        .then((r) => r.rows as Reconciliation[]),
    );
  }

  /** Project-wide three-way-match control: result/decision mix, exceptions, disputes and over-billing exposure. */
  async analytics(ctx: Ctx, projectId: string): Promise<ReconciliationAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select result, decision, ordered_variance from invoice_reconciliations where project_id = $1`, [projectId])
        .then((r) => r.rows as { result: string; decision: string; ordered_variance: string }[]),
    );
    return reconciliationAnalytics(rows);
  }

  /**
   * Record (or re-record) the reviewer's decision on the three-way match. The
   * numbers are recomputed from live data and snapshotted. Maker-checker: the
   * invoice creator may not reconcile their own invoice.
   */
  async reconcile(ctx: Ctx, invoiceId: string, dto: ReconcileInvoiceDto): Promise<Reconciliation> {
    const orgId = this.requireOrg(ctx);
    if (dto.decision === 'disputed' && !dto.note) throw new BadRequestException('A disputed reconciliation needs a note');
    const tolerance = dto.tolerance ?? 0;
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const inv = await this.loadInvoice(client, invoiceId);
      if (inv.created_by && inv.created_by === ctx.userId) {
        throw new ForbiddenException('The invoice creator cannot reconcile it (maker-checker)');
      }
      const c = await this.compute(client, inv, tolerance);
      const row = (
        await client.query(
          `insert into invoice_reconciliations
             (org_id, project_id, invoice_id, po_id, ordered_amount, received_amount, invoiced_amount,
              this_invoice_amount, ordered_variance, received_variance, tolerance, result, decision, note, reconciled_by)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, current_user_id())
           on conflict (invoice_id) do update set
             po_id = excluded.po_id,
             ordered_amount = excluded.ordered_amount,
             received_amount = excluded.received_amount,
             invoiced_amount = excluded.invoiced_amount,
             this_invoice_amount = excluded.this_invoice_amount,
             ordered_variance = excluded.ordered_variance,
             received_variance = excluded.received_variance,
             tolerance = excluded.tolerance,
             result = excluded.result,
             decision = excluded.decision,
             note = excluded.note,
             reconciled_by = current_user_id(),
             version = invoice_reconciliations.version + 1
           returning ${RECON_COLS}`,
          [
            inv.project_id, inv.id, c.po_id, c.ordered_amount, c.received_amount, c.invoiced_amount,
            c.this_invoice_amount, c.ordered_variance, c.received_variance, tolerance.toFixed(4), c.result, dto.decision, dto.note ?? null,
          ],
        )
      ).rows[0] as Reconciliation;
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'vendor_invoice', $1)`,
        [inv.id, `invoice.reconcile.${dto.decision}`],
      );
      return row;
    });
  }
}
