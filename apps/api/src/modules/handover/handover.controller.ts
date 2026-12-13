import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddItemDto, CreatePackageDto, RejectPackageDto, UpdatePackageDto } from './dto/handover.dto';
import { HandoverService } from './handover.service';

@Controller('handover')
export class HandoverController {
  constructor(private readonly handover: HandoverService) {}

  @Get()
  @RequirePermission('handover:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
  ) {
    return { data: await this.handover.list(ctx, { projectId, status }) };
  }

  @Post()
  @RequirePermission('handover:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePackageDto) {
    return { data: await this.handover.create(ctx, dto) };
  }

  @Get('analytics')
  @RequirePermission('handover:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.handover.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('handover:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.handover.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('handover:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdatePackageDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.handover.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/items')
  @RequirePermission('handover:manage')
  async addItem(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddItemDto) {
    return { data: await this.handover.addItem(ctx, id, dto) };
  }

  @Delete(':id/items/:itemId')
  @RequirePermission('handover:manage')
  async removeItem(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    await this.handover.removeItem(ctx, id, itemId);
    return { data: { ok: true } };
  }

  @Post(':id/issue')
  @RequirePermission('handover:manage')
  async issue(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.handover.issue(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/accept')
  @RequirePermission('handover:accept')
  async accept(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.handover.accept(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reject')
  @RequirePermission('handover:accept')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: RejectPackageDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.handover.reject(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/reopen')
  @RequirePermission('handover:manage')
  async reopen(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.handover.reopen(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/share')
  @RequirePermission('handover:manage')
  async share(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.handover.createShareLink(ctx, id) };
  }

  @Delete(':id/share')
  @RequirePermission('handover:manage')
  async revokeShare(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.handover.revokeShareLink(ctx, id);
    return { data: { ok: true } };
  }
}
