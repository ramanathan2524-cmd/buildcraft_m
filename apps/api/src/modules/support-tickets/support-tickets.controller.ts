import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddCommentDto, CreateTicketDto, UpdateSlaSettingsDto, UpdateTicketDto } from './dto/support-tickets.dto';
import { SupportTicketsService } from './support-tickets.service';

@Controller('support-tickets')
export class SupportTicketsController {
  constructor(private readonly tickets: SupportTicketsService) {}

  @Get()
  @RequirePermission('ticket:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('status') status?: string,
    @Query('assignee') assignee?: string,
    @Query('requester') requester?: string,
  ) {
    return { data: await this.tickets.list(ctx, { status, assignee, requester }) };
  }

  @Post()
  @RequirePermission('ticket:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateTicketDto) {
    return { data: await this.tickets.create(ctx, dto) };
  }

  // SLA policy — static paths declared before ':id' so they are not read as an id.
  @Get('sla')
  @RequirePermission('ticket:manage')
  async getSla(@CurrentContext() ctx: RequestContext) {
    return { data: await this.tickets.getSlaSettings(ctx) };
  }

  @Put('sla')
  @RequirePermission('ticket:manage')
  async putSla(@CurrentContext() ctx: RequestContext, @Body() dto: UpdateSlaSettingsDto) {
    return { data: await this.tickets.updateSlaSettings(ctx, dto) };
  }

  // Triage/reporting view — agents only.
  @Get('analytics')
  @RequirePermission('ticket:manage')
  async analytics(@CurrentContext() ctx: RequestContext) {
    return { data: await this.tickets.analytics(ctx) };
  }

  // The at-risk SLA queue — agents only.
  @Get('watchlist')
  @RequirePermission('ticket:manage')
  async watchlist(@CurrentContext() ctx: RequestContext) {
    return { data: await this.tickets.watchlist(ctx) };
  }

  @Get(':id')
  @RequirePermission('ticket:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.tickets.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('ticket:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.tickets.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/comments')
  @RequirePermission('ticket:comment')
  async addComment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddCommentDto) {
    return { data: await this.tickets.addComment(ctx, id, dto) };
  }
}
