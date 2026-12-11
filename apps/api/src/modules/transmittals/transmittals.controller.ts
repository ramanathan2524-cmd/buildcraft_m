import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddTransmittalItemDto, CreateTransmittalDto, UpdateTransmittalDto } from './dto/transmittals.dto';
import { TransmittalsService } from './transmittals.service';

@Controller('transmittals')
export class TransmittalsController {
  constructor(private readonly transmittals: TransmittalsService) {}

  @Get()
  @RequirePermission('transmittal:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.transmittals.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('transmittal:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateTransmittalDto) {
    return { data: await this.transmittals.create(ctx, dto) };
  }

  // --- Item removal (literal 'items' declared before :id) ----------------
  @Delete('items/:itemId')
  @RequirePermission('transmittal:create')
  async removeItem(@CurrentContext() ctx: RequestContext, @Param('itemId') itemId: string) {
    return { data: await this.transmittals.removeItem(ctx, itemId) };
  }

  @Get('analytics')
  @RequirePermission('transmittal:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.transmittals.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('transmittal:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.transmittals.get(ctx, id) };
  }

  @Post(':id/items')
  @RequirePermission('transmittal:create')
  async addItem(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddTransmittalItemDto) {
    return { data: await this.transmittals.addItem(ctx, id, dto) };
  }

  @Post(':id/issue')
  @RequirePermission('transmittal:create')
  async issue(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.transmittals.issue(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/acknowledge')
  @RequirePermission('transmittal:acknowledge')
  async acknowledge(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.transmittals.acknowledge(ctx, id, Number(ifMatch)) };
  }

  @Patch(':id')
  @RequirePermission('transmittal:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateTransmittalDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.transmittals.update(ctx, id, dto, Number(ifMatch)) };
  }
}
