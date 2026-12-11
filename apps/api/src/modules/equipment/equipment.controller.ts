import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddEquipmentLogDto, AssignEquipmentDto, CreateEquipmentDto, UpdateEquipmentDto } from './dto/equipment.dto';
import { EquipmentService } from './equipment.service';

@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipment: EquipmentService) {}

  @Get()
  @RequirePermission('equipment:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('status') status?: string,
    @Query('projectId') projectId?: string,
  ) {
    return { data: await this.equipment.list(ctx, { status, projectId }) };
  }

  @Post()
  @RequirePermission('equipment:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateEquipmentDto) {
    return { data: await this.equipment.create(ctx, dto) };
  }

  // Fleet analytics — literal path declared before ':id'.
  @Get('analytics')
  @RequirePermission('equipment:read')
  async analytics(@CurrentContext() ctx: RequestContext) {
    return { data: await this.equipment.analytics(ctx) };
  }

  @Get(':id')
  @RequirePermission('equipment:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.equipment.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('equipment:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateEquipmentDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.equipment.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/assign')
  @RequirePermission('equipment:assign')
  async assign(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: AssignEquipmentDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.equipment.assign(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/release')
  @RequirePermission('equipment:assign')
  async release(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.equipment.release(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/maintenance')
  @RequirePermission('equipment:assign')
  async maintenance(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.equipment.toMaintenance(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/return')
  @RequirePermission('equipment:assign')
  async returnFromMaintenance(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.equipment.fromMaintenance(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/retire')
  @RequirePermission('equipment:manage')
  async retire(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.equipment.retire(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/logs')
  @RequirePermission('equipment:log')
  async addLog(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddEquipmentLogDto) {
    return { data: await this.equipment.addLog(ctx, id, dto) };
  }
}
