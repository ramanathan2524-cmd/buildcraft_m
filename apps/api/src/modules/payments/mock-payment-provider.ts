import { BadRequestException, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  CreateIntentInput,
  PaymentProvider,
  PaymentWebhookEvent,
  ProviderIntent,
} from './payment-provider';

/**
 * A self-contained payment provider for development, demos and tests. It mints
 * Stripe-shaped intents (a provider ref + an opaque client secret) and verifies
 * webhooks exactly as a real gateway does: an HMAC-SHA256 over `${t}.${rawBody}`
 * under a shared secret, carried in a `t=<unix>,v1=<hex>` signature header,
 * compared in constant time and rejected when stale. Swapping in a live Stripe
 * adapter therefore changes only this class — the service, routes, schema and
 * tests are unchanged.
 *
 * The signing secret comes from MOCK_PAYMENT_WEBHOOK_SECRET (a fixed dev
 * default when unset). {@link signWebhook} is exposed so tests and a sandbox
 * "confirm payment" button can produce a valid callback.
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock';

  /** Reject a signed payload older than this (replay protection), in seconds. */
  private static readonly TOLERANCE_S = 5 * 60;

  private secret(): string {
    return process.env.MOCK_PAYMENT_WEBHOOK_SECRET ?? 'whsec_mock_dev_secret';
  }

  async createIntent(input: CreateIntentInput): Promise<ProviderIntent> {
    // Deterministic-shaped but unique refs, namespaced like a real provider.
    const ref = `pi_mock_${randomBytes(12).toString('hex')}`;
    const secret = `${ref}_secret_${randomBytes(8).toString('hex')}`;
    void input; // amount/idempotency would be forwarded to a real gateway here
    return { providerRef: ref, clientSecret: secret, status: 'requires_payment' };
  }

  /** Build a valid signature header for a raw body — used by tests / the sandbox. */
  signWebhook(rawBody: string, atUnixSeconds?: number): string {
    const t = atUnixSeconds ?? Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', this.secret()).update(`${t}.${rawBody}`, 'utf8').digest('hex');
    return `t=${t},v1=${v1}`;
  }

  parseWebhook(rawBody: string, signatureHeader: string | undefined): PaymentWebhookEvent | null {
    if (!signatureHeader) throw new BadRequestException('Missing payment signature');

    const parts = Object.fromEntries(
      signatureHeader.split(',').map((kv) => {
        const i = kv.indexOf('=');
        return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
      }),
    );
    const t = Number(parts.t);
    const v1 = parts.v1;
    if (!Number.isFinite(t) || !v1) throw new BadRequestException('Malformed payment signature');

    // Reject stale timestamps to blunt replay of a captured callback.
    if (Math.abs(Math.floor(Date.now() / 1000) - t) > MockPaymentProvider.TOLERANCE_S) {
      throw new BadRequestException('Payment signature has expired');
    }

    const expected = createHmac('sha256', this.secret()).update(`${t}.${rawBody}`, 'utf8').digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(v1, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Invalid payment signature');
    }

    let body: { type?: string; providerRef?: string; reason?: string };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new BadRequestException('Payment webhook body is not valid JSON');
    }
    if (!body.providerRef) throw new BadRequestException('Payment webhook missing providerRef');

    if (body.type === 'payment.succeeded') {
      return { providerRef: body.providerRef, outcome: 'succeeded' };
    }
    if (body.type === 'payment.failed') {
      return { providerRef: body.providerRef, outcome: 'failed', reason: body.reason };
    }
    return null; // a well-formed but irrelevant event
  }
}
