/**
 * Provider-agnostic payment seam. The subscriptions layer records *what is
 * owed* (invoices, 0074) and *intents to settle* (payment_intents, 0076); a
 * PaymentProvider is the adapter that actually talks to a gateway. The built-in
 * {@link MockPaymentProvider} implements this deterministically so the whole
 * checkout→webhook→paid loop is testable without live keys; a real Stripe or
 * Razorpay adapter implements the same interface and is a drop-in (bind it to
 * {@link PAYMENT_PROVIDER} in the module).
 */

/** Input to open a payment against an invoice. */
export interface CreateIntentInput {
  orgId: string;
  invoiceId: string;
  amountCents: number;
  currency: string;
  /** Stable key so a retry does not create a duplicate charge at the provider. */
  idempotencyKey: string;
}

/** What the provider hands back when an intent is created. */
export interface ProviderIntent {
  /** The provider's own id for this intent (unique within the provider). */
  providerRef: string;
  /** Opaque token the client completes the payment with (e.g. Stripe client_secret). */
  clientSecret: string;
  status: 'requires_payment' | 'processing';
}

/** A settlement outcome parsed from a verified provider webhook. */
export interface PaymentWebhookEvent {
  providerRef: string;
  outcome: 'succeeded' | 'failed';
  /** Provider-supplied failure reason, when the outcome is `failed`. */
  reason?: string;
}

export interface PaymentProvider {
  /** Stable provider name stored on every intent (`mock`, `stripe`, …). */
  readonly name: string;

  /** Open a payment intent at the provider for an invoice. */
  createIntent(input: CreateIntentInput): Promise<ProviderIntent>;

  /**
   * Verify a raw webhook body against its signature header and parse it into a
   * normalized event. Returns null for a well-formed but irrelevant event.
   * Throws when the signature is missing or invalid — the caller maps that to
   * 400 so a forged callback never settles an invoice.
   */
  parseWebhook(rawBody: string, signatureHeader: string | undefined): PaymentWebhookEvent | null;
}

/** Nest DI token for the active provider. */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
