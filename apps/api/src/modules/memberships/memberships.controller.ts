import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { SetMemberRoleDto } from './dto/memberships.dto';
import { MembershipsService } from './memberships.service';

/**
 * Member & role administration for the active organization. All operations need
 * `membership:administer`; the service additionally enforces that an admin cannot
 * change/suspend/revoke their own membership and that the last active owner
 * cannot be removed or demoted.
 */
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RequirePermission('membership:administer')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.memberships.list(ctx) };
  }

  @Get('roles')
  @RequirePermission('membership:administer')
  async roles(@CurrentContext() ctx: RequestContext) {
    return { data: await this.memberships.listRoles(ctx) };
  }

  @Patch(':userId/role')
  @RequirePermission('membership:administer')
  async setRole(@CurrentContext() ctx: RequestContext, @Param('userId') userId: string, @Body() dto: SetMemberRoleDto) {
    return { data: await this.memberships.setRole(ctx, userId, dto) };
  }

  @Post(':userId/suspend')
  @RequirePermission('membership:administer')
  async suspend(@CurrentContext() ctx: RequestContext, @Param('userId') userId: string) {
    return { data: await this.memberships.suspend(ctx, userId) };
  }

  @Post(':userId/reactivate')
  @RequirePermission('membership:administer')
  async reactivate(@CurrentContext() ctx: RequestContext, @Param('userId') userId: string) {
    return { data: await this.memberships.reactivate(ctx, userId) };
  }

  @Post(':userId/revoke')
  @RequirePermission('membership:administer')
  async revoke(@CurrentContext() ctx: RequestContext, @Param('userId') userId: string) {
    return { data: await this.memberships.revoke(ctx, userId) };
  }
}
