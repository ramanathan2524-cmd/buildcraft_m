import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { RegisterDeviceTokenDto, RevokeDeviceTokenDto } from './dto/device-token.dto';
import { NotificationsService } from './notifications.service';

/**
 * Personal notification feed — no @RequirePermission; RLS restricts rows to the
 * caller (notif_self_*). Any authenticated member reads/updates only their own.
 */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(@CurrentContext() ctx: RequestContext, @Query('unread') unread?: string) {
    return { data: await this.notifications.listMine(ctx, unread === 'true') };
  }

  @Get('unread-count')
  async unreadCount(@CurrentContext() ctx: RequestContext) {
    return { data: { count: await this.notifications.unreadCount(ctx) } };
  }

  @Post('read-all')
  async readAll(@CurrentContext() ctx: RequestContext) {
    return { data: { updated: await this.notifications.markAllRead(ctx) } };
  }

  @Post('device-tokens')
  async registerToken(@CurrentContext() ctx: RequestContext, @Body() dto: RegisterDeviceTokenDto) {
    await this.notifications.registerDeviceToken(ctx, dto.platform, dto.token);
    return { data: { ok: true } };
  }

  @Delete('device-tokens')
  async revokeToken(@CurrentContext() ctx: RequestContext, @Body() dto: RevokeDeviceTokenDto) {
    await this.notifications.revokeDeviceToken(ctx, dto.token);
    return { data: { ok: true } };
  }

  @Post(':id/read')
  async read(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.notifications.markRead(ctx, id);
    return { data: { ok: true } };
  }
}
