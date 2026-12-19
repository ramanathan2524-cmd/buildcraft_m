import { PermissionsService } from '../auth/permissions.service';
import { Controller, ForbiddenException, Get } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly orgs: OrganizationsService,
    private readonly permissions: PermissionsService,
  ) {}

  /** UI hints only. Guards independently enforce every protected operation. */
  @Get('active/permissions')
  async access(@CurrentContext() ctx: RequestContext) {
    if (!ctx.orgId) throw new ForbiddenException('No active organization selected');
    const keys = ctx.apiKeyScopes ?? await this.permissions.effectivePermissions({
      orgId: ctx.orgId, userId: ctx.userId,
    });
    return { data: [...keys].sort() };
  }

  /** List organizations the authenticated user belongs to (for org switching). */
  @Get()
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.orgs.listForUser(ctx.userId) };
  }

  /** The currently active organization (requires X-Org-Id + membership). */
  @Get('active')
  async active(@CurrentContext() ctx: RequestContext) {
    return { data: await this.orgs.getActive(ctx.orgId, ctx.userId) };
  }
}
