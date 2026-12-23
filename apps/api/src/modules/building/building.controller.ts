import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { BuildingService } from './building.service';
import { CITIES } from './cities';
import { CreatePlanDto, PlanInputDto, SavePlanDto, SaveRatesDto } from './dto/building.dto';

/** Cost and Tamil Nadu building-rule checks for a finished design. */
@Controller('building')
export class BuildingController {
  constructor(private readonly building: BuildingService) {}

  @Get('cities')
  @RequirePermission('estimate:read')
  cities() {
    return { data: CITIES };
  }

  @Get('rates')
  @RequirePermission('estimate:read')
  async rates(@CurrentContext() ctx: RequestContext, @Query('city') city?: string) {
    return { data: await this.building.getRates(ctx, city ?? 'chennai') };
  }

  @Put('rates')
  @RequirePermission('estimate:approve')
  async saveRates(@CurrentContext() ctx: RequestContext, @Body() dto: SaveRatesDto) {
    return { data: await this.building.saveRates(ctx, dto) };
  }

  @Post('calculate')
  @RequirePermission('estimate:read')
  async calculate(@CurrentContext() ctx: RequestContext, @Body() dto: PlanInputDto) {
    return { data: await this.building.calculate(ctx, dto) };
  }

  @Get('plans')
  @RequirePermission('estimate:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.building.listPlans(ctx, projectId) };
  }

  @Post('plans')
  @RequirePermission('estimate:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePlanDto) {
    return { data: await this.building.createPlan(ctx, dto) };
  }

  @Put('plans/:id')
  @RequirePermission('estimate:create')
  async update(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SavePlanDto, @Headers('if-match') ifMatch?: string) {
    return { data: await this.building.updatePlan(ctx, id, dto, Number(ifMatch)) };
  }

  @Delete('plans/:id')
  @RequirePermission('estimate:create')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.building.deletePlan(ctx, id) };
  }

  /** Turns the plan into a draft estimate that goes through the usual approval. */
  @Post('plans/:id/estimate')
  @RequirePermission('estimate:create')
  async toEstimate(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.building.createEstimate(ctx, id) };
  }
}
