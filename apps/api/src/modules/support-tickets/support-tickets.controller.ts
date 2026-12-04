import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddCommentDto, CreateTicketDto, UpdateTicketDto } from './dto/support-tickets.dto';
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
