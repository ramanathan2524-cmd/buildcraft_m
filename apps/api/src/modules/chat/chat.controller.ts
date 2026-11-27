import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddMemberDto, CreateChannelDto, PostMessageDto } from './dto/chat.dto';
import { ChatService } from './chat.service';

@Controller('chat/channels')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  @RequirePermission('chat:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.chat.listChannels(ctx) };
  }

  @Post()
  @RequirePermission('chat:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateChannelDto) {
    return { data: await this.chat.createChannel(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('chat:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.chat.getChannel(ctx, id) };
  }

  @Post(':id/members')
  @RequirePermission('chat:manage')
  async addMember(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddMemberDto) {
    return { data: await this.chat.addMember(ctx, id, dto.userId) };
  }

  @Get(':id/messages')
  @RequirePermission('chat:read')
  async messages(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Query('before') before?: string) {
    return { data: await this.chat.listMessages(ctx, id, before) };
  }

  @Post(':id/messages')
  @RequirePermission('chat:send')
  async post(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: PostMessageDto) {
    return { data: await this.chat.postMessage(ctx, id, dto) };
  }

  @Post(':id/read')
  @RequirePermission('chat:read')
  async read(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.chat.markRead(ctx, id);
    return { data: { ok: true } };
  }
}
