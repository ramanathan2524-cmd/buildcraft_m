/**
 * HTTP e2e for subscription payments (phase 8). Against a real database through
 * the restricted runtime role, exercising the full checkout → webhook → paid
 * loop with the built-in mock provider:
 *   • checkout on an open invoice mints a provider intent (ref + client secret)
 *     and requires subscription:manage;
 *   • a correctly signed `payment.succeeded` webhook (unauthenticated) settles
 *     the invoice to paid; a repeat is idempotent;
 *   • a forged/tampered signature is refused (400) and settles nothing;
 *   • a `payment.failed` webhook marks the intent failed and leaves the invoice
 *     open (a later success still pays it);
 *   • a paid / voided / zero-fee invoice cannot be checked out;
 *   • intents are tenant-isolated (an org cannot check out another org's invoice).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';
import { MockPaymentProvider } from '../../src/modules/payments/mock-payment-provider';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Invoice { id: string; number: string; amountCents: number; status: 'open' | 'paid' | 'void' }
interface Renewal { invoice: Invoice | null }
interface Checkout { intentId: string; invoiceId: string; providerRef: string; clientSecret: string; status: string }
interface WebhookResult { handled: boolean; outcome?: string; invoicePaid?: boolean; alreadyProcessed?: boolean }

d('HTTP e2e — subscription payments', () => {
  let h: E2EHarness;
  const provider = new MockPaymentProvider();

  beforeAll(async () => {
    process.env.MOCK_PAYMENT_WEBHOOK_SECRET = 'whsec_e2e_secret';
    h = await createHarness();
  });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const setPlan = (tok: string, org: string, planCode: string) =>
    h.call('/subscription/plan', { tok, org, method: 'POST', body: { planCode } });
  const renew = (tok: string, org: string) => h.call('/subscription/renew', { tok, org, method: 'POST' });

  /** Renew the given plan and return the fresh open invoice. */
  async function openInvoice(tok: string, org: string, planCode: string): Promise<Invoice> {
    await setPlan(tok, org, planCode);
    const r = await json<Renewal>(await renew(tok, org));
    if (!r.invoice) throw new Error('expected an invoice');
    return r.invoice;
  }

  /** Post a signed provider webhook (unauthenticated). */
  function postWebhook(body: Record<string, unknown>, sig?: string): Promise<Response> {
    const raw = JSON.stringify(body);
    const signature = sig ?? provider.signWebhook(raw);
    return h.call('/public/payments/webhook', {
      method: 'POST',
      body,
      headers: { 'x-payment-signature': signature },
    });
  }

  it('checks out an open invoice and settles it via a signed webhook', async () => {
    const owner = await h.token(OWNER);
    const inv = await openInvoice(owner, ACME, 'pro'); // ₹19,900 → open invoice
    expect(inv.status).toBe('open');

    const checkout = await json<Checkout>(
      await h.call(`/subscription/invoices/${inv.id}/checkout`, { tok: owner, org: ACME, method: 'POST' }),
    );
    expect(checkout.providerRef).toMatch(/^pi_mock_/);
    expect(checkout.clientSecret).toBeTruthy();
    expect(checkout.status).toBe('requires_payment');

    // The provider confirms payment out-of-band with a signed callback.
    const res = await postWebhook({ type: 'payment.succeeded', providerRef: checkout.providerRef });
    expect(res.status).toBe(200);
    const result = await json<WebhookResult>(res);
    expect(result).toMatchObject({ handled: true, outcome: 'succeeded', invoicePaid: true });

    // The invoice is now paid.
    const list = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: owner, org: ACME }));
    expect(list.find((i) => i.id === inv.id)?.status).toBe('paid');

    // A duplicate callback is idempotent — no double settlement.
    const dup = await json<WebhookResult>(
      await postWebhook({ type: 'payment.succeeded', providerRef: checkout.providerRef }),
    );
    expect(dup).toMatchObject({ handled: true, alreadyProcessed: true });
  });

  it('refuses a forged webhook signature and settles nothing', async () => {
    const owner = await h.token(OWNER);
    const inv = await openInvoice(owner, ACME, 'pro');
    const checkout = await json<Checkout>(
      await h.call(`/subscription/invoices/${inv.id}/checkout`, { tok: owner, org: ACME, method: 'POST' }),
    );

    // Valid signature over a DIFFERENT body than the one sent → rejected.
    const forged = provider.signWebhook(JSON.stringify({ type: 'payment.succeeded', providerRef: 'pi_mock_EVIL' }));
    const bad = await postWebhook({ type: 'payment.succeeded', providerRef: checkout.providerRef }, forged);
    expect(bad.status).toBe(400);

    // A missing signature is also refused.
    const noSig = await h.call('/public/payments/webhook', {
      method: 'POST',
      body: { type: 'payment.succeeded', providerRef: checkout.providerRef },
    });
    expect(noSig.status).toBe(400);

    // The invoice is untouched.
    const list = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: owner, org: ACME }));
    expect(list.find((i) => i.id === inv.id)?.status).toBe('open');
  });

  it('records a failed payment and leaves the invoice open for retry', async () => {
    const owner = await h.token(OWNER);
    const inv = await openInvoice(owner, ACME, 'pro');
    const checkout = await json<Checkout>(
      await h.call(`/subscription/invoices/${inv.id}/checkout`, { tok: owner, org: ACME, method: 'POST' }),
    );

    const failed = await json<WebhookResult>(
      await postWebhook({ type: 'payment.failed', providerRef: checkout.providerRef, reason: 'card_declined' }),
    );
    expect(failed).toMatchObject({ handled: true, outcome: 'failed' });

    // Invoice is still open.
    let list = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: owner, org: ACME }));
    expect(list.find((i) => i.id === inv.id)?.status).toBe('open');

    // A subsequent success on the same intent still settles it.
    const ok = await json<WebhookResult>(
      await postWebhook({ type: 'payment.succeeded', providerRef: checkout.providerRef }),
    );
    expect(ok).toMatchObject({ handled: true, invoicePaid: true });
    list = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: owner, org: ACME }));
    expect(list.find((i) => i.id === inv.id)?.status).toBe('paid');
  });

  it('refuses checkout for paid, voided and zero-fee invoices, and gates by permission', async () => {
    const owner = await h.token(OWNER);

    // Zero-fee (Free) invoice is auto-paid → nothing to check out (already paid → 400).
    const free = await openInvoice(owner, ACME, 'free');
    expect(free.status).toBe('paid');
    expect(
      (await h.call(`/subscription/invoices/${free.id}/checkout`, { tok: owner, org: ACME, method: 'POST' })).status,
    ).toBe(400);

    // A voided invoice cannot be checked out.
    const toVoid = await openInvoice(owner, ACME, 'pro');
    await h.call(`/subscription/invoices/${toVoid.id}/void`, { tok: owner, org: ACME, method: 'POST' });
    expect(
      (await h.call(`/subscription/invoices/${toVoid.id}/checkout`, { tok: owner, org: ACME, method: 'POST' })).status,
    ).toBe(400);

    // A non-owner cannot open a checkout.
    const open = await openInvoice(owner, ACME, 'pro');
    expect(
      (await h.call(`/subscription/invoices/${open.id}/checkout`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status,
    ).toBe(403);
  });

  it('isolates intents between tenants', async () => {
    const owner = await h.token(OWNER);
    const acmeInv = await openInvoice(owner, ACME, 'pro');

    // Globex owner cannot check out Acme's invoice — RLS hides it → 404.
    const g = await h.token(GLOBEX_OWNER);
    expect(
      (await h.call(`/subscription/invoices/${acmeInv.id}/checkout`, { tok: g, org: GLOBEX, method: 'POST' })).status,
    ).toBe(404);
  });
});
