import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  CompleteWorkOrderDto,
  CreateScheduleDto,
  CreateWorkOrderDto,
  UpdateScheduleDto,
} from './dto/maintenance.dto';
import { MaintenanceService } from './maintenance.service';

@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  // ---- PPM run (literal, before any ':id') ------------------------------

  @Post('run')
  @RequirePermission('maintenance:plan')
  async run(@CurrentContext() ctx: RequestContext) {
    return { data: await this.maintenance.run(ctx) };
  }

  // ---- Schedules --------------------------------------------------------

  @Get('schedules')
  @RequirePermission('maintenance:read')
  async listSchedules(
    @CurrentContext() ctx: RequestContext,
    @Query('assetId') assetId?: string,
    @Query('status') status?: string,
  ) {
    return { data: await this.maintenance.listSchedules(ctx, { assetId, status }) };
  }

  @Post('schedules')
  @RequirePermission('maintenance:plan')
  async createSchedule(@CurrentContext() ctx: RequestContext, @Body() dto: CreateScheduleDto) {
    return { data: await this.maintenance.createSchedule(ctx, dto) };
  }

  @Get('schedules/:id')
  @RequirePermission('maintenance:read')
  async getSchedule(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.maintenance.getSchedule(ctx, id) };
  }

  @Patch('schedules/:id')
  @RequirePermission('maintenance:plan')
  async updateSchedule(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateScheduleDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.updateSchedule(ctx, id, dto, Number(ifMatch)) };
  }

  @Post('schedules/:id/pause')
  @RequirePermission('maintenance:plan')
  async pauseSchedule(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.setScheduleStatus(ctx, id, 'paused', Number(ifMatch)) };
  }

  @Post('schedules/:id/resume')
  @RequirePermission('maintenance:plan')
  async resumeSchedule(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.setScheduleStatus(ctx, id, 'active', Number(ifMatch)) };
  }

  // ---- Work orders ------------------------------------------------------

  @Get('work-orders/compliance')
  @RequirePermission('maintenance:read')
  async compliance(@CurrentContext() ctx: RequestContext, @Query('assetId') assetId?: string) {
    return { data: await this.maintenance.compliance(ctx, assetId) };
  }

  @Get('work-orders')
  @RequirePermission('maintenance:read')
  async listWorkOrders(
    @CurrentContext() ctx: RequestContext,
    @Query('assetId') assetId?: string,
    @Query('status') status?: string,
    @Query('scheduleId') scheduleId?: string,
  ) {
    return { data: await this.maintenance.listWorkOrders(ctx, { assetId, status, scheduleId }) };
  }

  @Post('work-orders')
  @RequirePermission('maintenance:plan')
  async createWorkOrder(@CurrentContext() ctx: RequestContext, @Body() dto: CreateWorkOrderDto) {
    return { data: await this.maintenance.createWorkOrder(ctx, dto) };
  }

  @Post('work-orders/:id/complete')
  @RequirePermission('maintenance:perform')
  async completeWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: CompleteWorkOrderDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.completeWorkOrder(ctx, id, dto, Number(ifMatch)) };
  }

  @Post('work-orders/:id/verify')
  @RequirePermission('maintenance:verify')
  async verifyWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.verifyWorkOrder(ctx, id, Number(ifMatch)) };
  }

  @Post('work-orders/:id/cancel')
  @RequirePermission('maintenance:plan')
  async cancelWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.maintenance.cancelWorkOrder(ctx, id, Number(ifMatch)) };
  }
}
