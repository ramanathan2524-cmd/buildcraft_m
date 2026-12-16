import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DbService } from '../../db/db.service';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { PAYMENT_PROVIDER, type PaymentProvider } from './payment-provider';

export interface CheckoutResult {
  intentId: string;
  invoiceId: string;
  provider: string;
  providerRef: string;
  clientSecret: string;
  amountCents: number;
  currency: string;
  status: string;
}

export interface WebhookResult {
  handled: boolean;
  outcome?: 'succeeded' | 'failed';
  invoicePaid?: boolean;
  alreadyProcessed?: boolean;
}

interface InvoiceRow {
  id: string;
  amount_cents: number;
  currency: string;
  status: 'open' | 'paid' | 'void';
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DbService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  private requireOrg(ctx: RequestContext): string {
    if (!ctx.orgId) throw new BadRequestException('No active organization');
    return ctx.orgId;
  }

  /**
   * Open a payment against an invoice: create an intent at the provider and
   * record it. Only an `open` invoice can be paid; a `paid` or `void` invoice is
   * refused. The returned client secret is what a client-side SDK completes the
   * payment with; settlement arrives asynchronously via {@link handleWebhook}.
   */
  async createCheckout(ctx: RequestContext, invoiceId: string): Promise<CheckoutResult> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const inv = (
        await client.query(
          `select id, amount_cents, currency, status from subscription_invoices where id = $1`,
          [invoiceId],
        )
      ).rows[0] as InvoiceRow | undefined;
      if (!inv) throw new NotFoundException('Invoice not found');
      if (inv.status === 'paid') throw new BadRequestException('This invoice is already paid');
      if (inv.status === 'void') throw new BadRequestException('This invoice has been voided');
      if (inv.amount_cents <= 0) {
        throw new BadRequestException('This invoice has nothing to pay');
      }

      const intent = await this.provider.createIntent({
        orgId,
        invoiceId: inv.id,
        amountCents: inv.amount_cents,
        currency: inv.currency,
        idempotencyKey: `${orgId}:${inv.id}:${randomUUID()}`,
      });

      const row = (
        await client.query(
          `insert into payment_intents
             (org_id, invoice_id, provider, provider_ref, client_secret, amount_cents, currency, status)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7)
           returning id`,
          [
            inv.id,
            this.provider.name,
            intent.providerRef,
            intent.clientSecret,
            inv.amount_cents,
            inv.currency,
            intent.status,
          ],
        )
      ).rows[0] as { id: string };

      return {
        intentId: row.id,
        invoiceId: inv.id,
        provider: this.provider.name,
        providerRef: intent.providerRef,
        clientSecret: intent.clientSecret,
        amountCents: inv.amount_cents,
        currency: inv.currency,
        status: intent.status,
      };
    });
  }

  /**
   * Settle (or fail) a payment from a verified provider callback. The request
   * carries no session, so the intent is resolved to its owning tenant by a
   * SECURITY DEFINER lookup, after which all writes run under that org's
   * context. Idempotent: a repeated success callback is a no-op.
   */
  async handleWebhook(rawBody: string, signatureHeader: string | undefined): Promise<WebhookResult> {
    // Verify + parse first; a forged or stale signature throws 400 here.
    const event = this.provider.parseWebhook(rawBody, signatureHeader);
    if (!event) return { handled: false };

    const resolved = (
      await this.db.query<{ org_id: string; invoice_id: string; intent_id: string; status: string }>(
        `select org_id, invoice_id, intent_id, status from resolve_payment_intent($1, $2)`,
        [this.provider.name, event.providerRef],
      )
    )[0];
    // Unknown ref: acknowledge without acting (don't leak existence, don't retry-storm).
    if (!resolved) return { handled: false };

    // Already settled → idempotent no-op.
    if (resolved.status === 'succeeded') {
      return { handled: true, outcome: 'succeeded', alreadyProcessed: true };
    }

    return this.db.withSettings({ 'app.current_org': resolved.org_id }, async (client) => {
      if (event.outcome === 'failed') {
        await client.query(
          `update payment_intents set status = 'failed', last_error = $2 where id = $1`,
          [resolved.intent_id, event.reason ?? 'payment failed'],
        );
        return { handled: true, outcome: 'failed' as const };
      }

      await client.query(`update payment_intents set status = 'succeeded', last_error = null where id = $1`, [
        resolved.intent_id,
      ]);
      // Mark the invoice paid only if it is still open (don't disturb void/paid).
      const upd = await client.query(
        `update subscription_invoices set status = 'paid', paid_at = now()
           where id = $1 and status = 'open' returning id`,
        [resolved.invoice_id],
      );
      return { handled: true, outcome: 'succeeded' as const, invoicePaid: upd.rowCount === 1 };
    });
  }
}
