import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import { InvitationsService } from './invitations.service';

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @RequirePermission('membership:administer')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.invitations.list(ctx) };
  }

  @Post()
  @RequirePermission('membership:administer')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateInvitationDto) {
    return { data: await this.invitations.create(ctx, dto) };
  }

  @Delete(':id')
  @RequirePermission('membership:administer')
  async revoke(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.invitations.revoke(ctx, id) };
  }
}
