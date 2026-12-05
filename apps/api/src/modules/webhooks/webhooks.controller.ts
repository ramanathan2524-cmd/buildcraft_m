import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateEndpointDto, UpdateEndpointDto } from './dto/webhooks.dto';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  // Run a dispatch cycle now (also runs on the scheduled-jobs cadence).
  @Post('dispatch')
  @RequirePermission('webhook:deliver')
  async dispatch(@CurrentContext() ctx: RequestContext) {
    return { data: await this.webhooks.dispatch(ctx) };
  }

  @Get()
  @RequirePermission('webhook:manage')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.webhooks.list(ctx) };
  }

  @Post()
  @RequirePermission('webhook:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateEndpointDto) {
    return { data: await this.webhooks.create(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('webhook:manage')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Query('status') status?: string) {
    return { data: await this.webhooks.get(ctx, id, status) };
  }

  @Patch(':id')
  @RequirePermission('webhook:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateEndpointDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.webhooks.update(ctx, id, dto, ifMatch ? Number(ifMatch) : undefined) };
  }

  @Post(':id/rotate-secret')
  @RequirePermission('webhook:manage')
  async rotateSecret(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.webhooks.rotateSecret(ctx, id) };
  }

  @Post(':id/ping')
  @RequirePermission('webhook:manage')
  async ping(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.webhooks.ping(ctx, id) };
  }

  @Post(':id/deliveries/:deliveryId/redeliver')
  @RequirePermission('webhook:manage')
  async redeliver(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('deliveryId') deliveryId: string,
  ) {
    return { data: await this.webhooks.redeliver(ctx, id, deliveryId) };
  }

  @Delete(':id')
  @RequirePermission('webhook:manage')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.webhooks.remove(ctx, id) };
  }
}
