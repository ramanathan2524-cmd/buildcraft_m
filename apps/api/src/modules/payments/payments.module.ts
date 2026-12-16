import { Module } from '@nestjs/common';
import { PAYMENT_PROVIDER } from './payment-provider';
import { MockPaymentProvider } from './mock-payment-provider';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PublicPaymentWebhookController } from './public-payment-webhook.controller';

/**
 * Billing payments. The active {@link PaymentProvider} is bound here — the
 * built-in {@link MockPaymentProvider} by default. To go live, bind a real
 * Stripe/Razorpay adapter to {@link PAYMENT_PROVIDER} instead; nothing else in
 * the module changes.
 */
@Module({
  controllers: [PaymentsController, PublicPaymentWebhookController],
  providers: [
    PaymentsService,
    MockPaymentProvider,
    { provide: PAYMENT_PROVIDER, useExisting: MockPaymentProvider },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
