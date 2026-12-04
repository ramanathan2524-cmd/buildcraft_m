import { Controller, Get, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ListAuditDto } from './dto/audit.dto';
import { AuditService } from './audit.service';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('facets')
  @RequirePermission('audit:read')
  async facets(@CurrentContext() ctx: RequestContext) {
    return { data: await this.audit.facets(ctx) };
  }

  @Get()
  @RequirePermission('audit:read')
  async list(@CurrentContext() ctx: RequestContext, @Query() query: ListAuditDto) {
    return { data: await this.audit.list(ctx, query) };
  }
}
