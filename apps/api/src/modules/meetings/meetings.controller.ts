import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  AddActionItemDto,
  CreateMeetingDto,
  SetActionStatusDto,
  UpdateActionItemDto,
  UpdateMeetingDto,
} from './dto/meetings.dto';
import { MeetingsService } from './meetings.service';

@Controller('meetings')
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService) {}

  @Get()
  @RequirePermission('meeting:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
  ) {
    return { data: await this.meetings.list(ctx, { projectId, status }) };
  }

  @Post()
  @RequirePermission('meeting:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateMeetingDto) {
    return { data: await this.meetings.create(ctx, dto) };
  }

  @Get('action-items/analytics')
  @RequirePermission('meeting:read')
  async actionAnalytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.meetings.actionAnalytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('meeting:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.meetings.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('meeting:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateMeetingDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.meetings.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/issue')
  @RequirePermission('meeting:manage')
  async issue(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.meetings.issue(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reopen')
  @RequirePermission('meeting:manage')
  async reopen(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.meetings.reopen(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/actions')
  @RequirePermission('meeting:manage')
  async addAction(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddActionItemDto) {
    return { data: await this.meetings.addActionItem(ctx, id, dto) };
  }

  @Patch(':id/actions/:itemId')
  @RequirePermission('meeting:manage')
  async updateAction(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateActionItemDto,
  ) {
    return { data: await this.meetings.updateActionItem(ctx, id, itemId, dto) };
  }

  @Post(':id/actions/:itemId/status')
  @RequirePermission('meeting:manage')
  async setActionStatus(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: SetActionStatusDto,
  ) {
    return { data: await this.meetings.setActionStatus(ctx, id, itemId, dto) };
  }

  @Delete(':id/actions/:itemId')
  @RequirePermission('meeting:manage')
  async removeAction(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    await this.meetings.removeActionItem(ctx, id, itemId);
    return { data: { ok: true } };
  }
}
