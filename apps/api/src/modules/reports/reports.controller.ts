import { Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ReportsService } from './reports.service';

@Controller('reports/snapshots')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @RequirePermission('portfolio:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.reports.list(ctx) };
  }

  // Capturing a report is a portfolio-run act, segregated from merely reading it.
  @Post()
  @RequirePermission('portfolio:alerts')
  async capture(@CurrentContext() ctx: RequestContext) {
    return { data: await this.reports.capture(ctx, 'manual') };
  }

  @Get(':id')
  @RequirePermission('portfolio:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.reports.get(ctx, id) };
  }
}
