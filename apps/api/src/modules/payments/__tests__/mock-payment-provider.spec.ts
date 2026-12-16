import { describe, it, expect, beforeAll } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { MockPaymentProvider } from '../mock-payment-provider';

describe('MockPaymentProvider', () => {
  let p: MockPaymentProvider;

  beforeAll(() => {
    process.env.MOCK_PAYMENT_WEBHOOK_SECRET = 'whsec_test_secret';
    p = new MockPaymentProvider();
  });

  it('mints a Stripe-shaped intent with a ref and client secret', async () => {
    const intent = await p.createIntent({
      orgId: 'o1',
      invoiceId: 'i1',
      amountCents: 490000,
      currency: 'INR',
      idempotencyKey: 'k1',
    });
    expect(intent.providerRef).toMatch(/^pi_mock_/);
    expect(intent.clientSecret).toContain('_secret_');
    expect(intent.status).toBe('requires_payment');
  });

  it('verifies a correctly signed success event', () => {
    const body = JSON.stringify({ type: 'payment.succeeded', providerRef: 'pi_mock_abc' });
    const sig = p.signWebhook(body);
    const event = p.parseWebhook(body, sig);
    expect(event).toEqual({ providerRef: 'pi_mock_abc', outcome: 'succeeded' });
  });

  it('parses a failure event with its reason', () => {
    const body = JSON.stringify({ type: 'payment.failed', providerRef: 'pi_mock_x', reason: 'card_declined' });
    const event = p.parseWebhook(body, p.signWebhook(body));
    expect(event).toEqual({ providerRef: 'pi_mock_x', outcome: 'failed', reason: 'card_declined' });
  });

  it('returns null for a well-formed but irrelevant event', () => {
    const body = JSON.stringify({ type: 'payment.created', providerRef: 'pi_mock_x' });
    expect(p.parseWebhook(body, p.signWebhook(body))).toBeNull();
  });

  it('rejects a tampered body (signature no longer matches)', () => {
    const body = JSON.stringify({ type: 'payment.succeeded', providerRef: 'pi_mock_abc' });
    const sig = p.signWebhook(body);
    const tampered = JSON.stringify({ type: 'payment.succeeded', providerRef: 'pi_mock_EVIL' });
    expect(() => p.parseWebhook(tampered, sig)).toThrow(BadRequestException);
  });

  it('rejects a missing signature', () => {
    const body = JSON.stringify({ type: 'payment.succeeded', providerRef: 'x' });
    expect(() => p.parseWebhook(body, undefined)).toThrow(BadRequestException);
  });

  it('rejects a stale timestamp (replay protection)', () => {
    const body = JSON.stringify({ type: 'payment.succeeded', providerRef: 'x' });
    const old = Math.floor(Date.now() / 1000) - 60 * 60; // an hour old
    expect(() => p.parseWebhook(body, p.signWebhook(body, old))).toThrow(BadRequestException);
  });

  it('rejects a signature made with the wrong secret', () => {
    const body = JSON.stringify({ type: 'payment.succeeded', providerRef: 'x' });
    const t = Math.floor(Date.now() / 1000);
    // A signature computed under a different secret.
    const bad = `t=${t},v1=${'0'.repeat(64)}`;
    expect(() => p.parseWebhook(body, bad)).toThrow(BadRequestException);
  });
});
