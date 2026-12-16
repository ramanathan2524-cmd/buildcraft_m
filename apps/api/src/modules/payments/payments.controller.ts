import { Controller, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { PaymentsService } from './payments.service';

/**
 * Authenticated billing-payment endpoints. Opening a checkout for a
 * subscription invoice is a billing action, so it requires subscription:manage.
 */
@Controller('subscription/invoices')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/checkout')
  @RequirePermission('subscription:manage')
  async checkout(@CurrentContext() ctx: RequestContext, @Param('id') invoiceId: string) {
    return { data: await this.payments.createCheckout(ctx, invoiceId) };
  }
}
