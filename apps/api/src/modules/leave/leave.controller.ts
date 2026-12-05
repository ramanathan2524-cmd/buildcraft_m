import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  CreateHolidayDto,
  CreateLeaveRequestDto,
  CreateLeaveTypeDto,
  RejectLeaveDto,
  UpdateLeaveTypeDto,
} from './dto/leave.dto';
import { LeaveService } from './leave.service';

@Controller('leave')
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  // Leave types — anyone who can request may list them; managers manage them.
  @Get('types')
  @RequirePermission('leave:request')
  async listTypes(@CurrentContext() ctx: RequestContext) {
    return { data: await this.leave.listTypes(ctx) };
  }

  @Post('types')
  @RequirePermission('leave:approve')
  async createType(@CurrentContext() ctx: RequestContext, @Body() dto: CreateLeaveTypeDto) {
    return { data: await this.leave.createType(ctx, dto) };
  }

  @Patch('types/:id')
  @RequirePermission('leave:approve')
  async updateType(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: UpdateLeaveTypeDto) {
    return { data: await this.leave.updateType(ctx, id, dto) };
  }

  // Public holidays — anyone who can request may list them (they affect the
  // working-day count); managers add and remove them.
  @Get('holidays')
  @RequirePermission('leave:request')
  async listHolidays(@CurrentContext() ctx: RequestContext, @Query('year') year?: string) {
    return { data: await this.leave.listHolidays(ctx, year ? Number(year) : undefined) };
  }

  @Post('holidays')
  @RequirePermission('leave:approve')
  async createHoliday(@CurrentContext() ctx: RequestContext, @Body() dto: CreateHolidayDto) {
    return { data: await this.leave.createHoliday(ctx, dto) };
  }

  @Delete('holidays/:id')
  @RequirePermission('leave:approve')
  async deleteHoliday(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.leave.deleteHoliday(ctx, id) };
  }

  // Requests.
  @Get('requests')
  @RequirePermission('leave:read')
  async listRequests(
    @CurrentContext() ctx: RequestContext,
    @Query('status') status?: string,
    @Query('userId') userId?: string,
  ) {
    return { data: await this.leave.listRequests(ctx, { status, userId }) };
  }

  @Get('requests/mine')
  @RequirePermission('leave:request')
  async listMine(@CurrentContext() ctx: RequestContext) {
    return { data: await this.leave.listMine(ctx) };
  }

  @Post('requests')
  @RequirePermission('leave:request')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateLeaveRequestDto) {
    return { data: await this.leave.create(ctx, dto) };
  }

  @Post('requests/:id/approve')
  @RequirePermission('leave:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.leave.approve(ctx, id, Number(ifMatch)) };
  }

  @Post('requests/:id/reject')
  @RequirePermission('leave:approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: RejectLeaveDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.leave.reject(ctx, id, Number(ifMatch), dto) };
  }

  @Post('requests/:id/cancel')
  @RequirePermission('leave:request')
  async cancel(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.leave.cancel(ctx, id, Number(ifMatch)) };
  }

  @Get('balance/mine')
  @RequirePermission('leave:request')
  async myBalance(@CurrentContext() ctx: RequestContext) {
    return { data: await this.leave.balanceFor(ctx, ctx.userId) };
  }

  @Get('balance')
  @RequirePermission('leave:read')
  async balance(@CurrentContext() ctx: RequestContext, @Query('userId') userId: string) {
    return { data: await this.leave.balanceFor(ctx, userId) };
  }
}
