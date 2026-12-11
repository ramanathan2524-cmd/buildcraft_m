import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AttendanceService } from './attendance.service';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post('check-in')
  @RequirePermission('attendance:create')
  async checkIn(@CurrentContext() ctx: RequestContext, @Body() dto: CheckInDto) {
    return { data: await this.attendance.checkIn(ctx, dto) };
  }

  @Post('check-out')
  @RequirePermission('attendance:create')
  async checkOut(@CurrentContext() ctx: RequestContext, @Body() dto: CheckOutDto) {
    return { data: await this.attendance.checkOut(ctx, dto) };
  }

  @Get('me')
  @RequirePermission('attendance:create')
  async mine(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.attendance.listMine(ctx, projectId) };
  }

  @Get()
  @RequirePermission('attendance:administer')
  async all(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.attendance.listForOrg(ctx, projectId) };
  }

  @Get('analytics')
  @RequirePermission('attendance:administer')
  async analytics(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('days') days?: string,
  ) {
    return { data: await this.attendance.analytics(ctx, { projectId, days: days ? Number(days) : undefined }) };
  }
}
