import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  CreateEstimateDto,
  DecideDto,
  EstimateItemInput,
  UpdateEstimateDto,
  UpdateItemDto,
} from './dto/estimates.dto';
import { EstimatesService } from './estimates.service';

@Controller('estimates')
export class EstimatesController {
  constructor(private readonly estimates: EstimatesService) {}

  @Get()
  @RequirePermission('estimate:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.estimates.listEstimates(ctx, projectId) };
  }

  @Post()
  @RequirePermission('estimate:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateEstimateDto) {
    return { data: await this.estimates.createEstimate(ctx, dto) };
  }

  @Get('analytics')
  @RequirePermission('estimate:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.estimates.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('estimate:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.estimates.getEstimate(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('estimate:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateEstimateDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.estimates.updateEstimate(ctx, id, dto, Number(ifMatch)) };
  }

  // --- Line items (draft only) -------------------------------------------
  @Post(':id/items')
  @RequirePermission('estimate:create')
  async addItem(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: EstimateItemInput) {
    return { data: await this.estimates.addItem(ctx, id, dto) };
  }

  @Patch('items/:itemId')
  @RequirePermission('estimate:create')
  async updateItem(@CurrentContext() ctx: RequestContext, @Param('itemId') itemId: string, @Body() dto: UpdateItemDto) {
    return { data: await this.estimates.updateItem(ctx, itemId, dto) };
  }

  @Delete('items/:itemId')
  @RequirePermission('estimate:create')
  async removeItem(@CurrentContext() ctx: RequestContext, @Param('itemId') itemId: string) {
    return { data: await this.estimates.removeItem(ctx, itemId) };
  }

  // --- Lifecycle ----------------------------------------------------------
  @Post(':id/submit')
  @RequirePermission('estimate:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.estimates.submitEstimate(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/approve')
  @RequirePermission('estimate:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.estimates.approveEstimate(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reject')
  @RequirePermission('estimate:approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.estimates.rejectEstimate(ctx, id, dto, Number(ifMatch)) };
  }
}
