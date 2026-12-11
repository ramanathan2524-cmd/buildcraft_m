import { Controller, Get, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AlertsService } from './alerts.service';
import { PortfolioService } from './portfolio.service';

@Controller('portfolio')
export class PortfolioController {
  constructor(
    private readonly portfolio: PortfolioService,
    private readonly alerts: AlertsService,
  ) {}

  @Get('overview')
  @RequirePermission('portfolio:read')
  async overview(@CurrentContext() ctx: RequestContext) {
    return { data: await this.portfolio.overview(ctx) };
  }

  @Get('action-items')
  @RequirePermission('portfolio:read')
  async actionItems(@CurrentContext() ctx: RequestContext) {
    return { data: await this.portfolio.actionItems(ctx) };
  }

  @Post('alerts/run')
  @RequirePermission('portfolio:alerts')
  async runAlerts(@CurrentContext() ctx: RequestContext) {
    return { data: await this.alerts.run(ctx) };
  }
}
