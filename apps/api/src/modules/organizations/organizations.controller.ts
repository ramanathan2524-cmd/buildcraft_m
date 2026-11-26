import { Controller, Get } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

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
