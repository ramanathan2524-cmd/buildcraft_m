import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { PaymentsService } from './payments.service';

/**
 * Unauthenticated provider callback. The gateway POSTs a settlement event here;
 * the request carries no session, so authenticity rests entirely on the signed
 * body (verified in the provider adapter), and the owning tenant is resolved
 * from the intent reference. The raw body is required for signature
 * verification — main.ts and the e2e harness create the app with
 * `rawBody: true`.
 */
@Controller('public/payments')
export class PublicPaymentWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-payment-signature') signature: string | undefined,
  ) {
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    return { data: await this.payments.handleWebhook(raw, signature) };
  }
}
