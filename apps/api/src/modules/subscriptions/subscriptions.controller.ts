import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ChangePlanDto, SetSeatsDto, StartTrialDto, SuspendDto } from './dto/subscriptions.dto';
import { FeatureGuard } from './feature.guard';
import { RequireFeature } from './require-feature.decorator';
import { SubscriptionsService } from './subscriptions.service';

@Controller('subscription')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get()
  @RequirePermission('subscription:read')
  async get(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.getSubscription(ctx) };
  }

  @Get('plans')
  @RequirePermission('subscription:read')
  async plans(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.listPlans(ctx) };
  }

  @Get('events')
  @RequirePermission('subscription:read')
  async events(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.events(ctx) };
  }

  @Post('plan')
  @RequirePermission('subscription:manage')
  async changePlan(@CurrentContext() ctx: RequestContext, @Body() dto: ChangePlanDto) {
    return { data: await this.subscriptions.changePlan(ctx, dto.planCode) };
  }

  @Post('seats')
  @RequirePermission('subscription:manage')
  async setSeats(@CurrentContext() ctx: RequestContext, @Body() dto: SetSeatsDto) {
    return { data: await this.subscriptions.setSeats(ctx, dto.seats) };
  }

  @Post('suspend')
  @RequirePermission('subscription:manage')
  async suspend(@CurrentContext() ctx: RequestContext, @Body() dto: SuspendDto) {
    return { data: await this.subscriptions.suspend(ctx, dto.reason) };
  }

  @Post('resume')
  @RequirePermission('subscription:manage')
  async resume(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.resume(ctx) };
  }

  @Post('cancel')
  @RequirePermission('subscription:manage')
  async cancel(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.cancel(ctx) };
  }

  @Post('trial')
  @RequirePermission('subscription:manage')
  async startTrial(@CurrentContext() ctx: RequestContext, @Body() dto: StartTrialDto) {
    return { data: await this.subscriptions.startTrial(ctx, dto.planCode, dto.days) };
  }

  @Post('activate')
  @RequirePermission('subscription:manage')
  async activate(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.activate(ctx) };
  }

  @Post('renew')
  @RequirePermission('subscription:manage')
  async renew(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.renew(ctx) };
  }

  @Get('invoices')
  @RequirePermission('subscription:read')
  async invoices(@CurrentContext() ctx: RequestContext) {
    return { data: await this.subscriptions.listInvoices(ctx) };
  }

  @Post('invoices/:id/pay')
  @RequirePermission('subscription:manage')
  async payInvoice(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.subscriptions.markInvoicePaid(ctx, id) };
  }

  @Post('invoices/:id/void')
  @RequirePermission('subscription:manage')
  async voidInvoice(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.subscriptions.voidInvoice(ctx, id) };
  }

  /**
   * Demonstration of plan feature-gating: this route is unlocked only for plans
   * that include `api_access` (Pro and above). A locked plan gets 402, not 403.
   */
  @Get('feature/api-access')
  @RequirePermission('subscription:read')
  @RequireFeature('api_access')
  @UseGuards(FeatureGuard)
  featureCheck() {
    return { data: { feature: 'api_access', enabled: true } };
  }
}
