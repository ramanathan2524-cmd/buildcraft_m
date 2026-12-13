import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ReconcileInvoiceDto } from './dto/reconciliation.dto';
import { ReconciliationService } from './reconciliation.service';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get()
  @RequirePermission('invoice:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.reconciliation.list(ctx, projectId) };
  }

  @Get('analytics')
  @RequirePermission('invoice:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.reconciliation.analytics(ctx, projectId) };
  }

  @Get('invoices/:invoiceId')
  @RequirePermission('invoice:read')
  async view(@CurrentContext() ctx: RequestContext, @Param('invoiceId') invoiceId: string) {
    return { data: await this.reconciliation.view(ctx, invoiceId) };
  }

  @Post('invoices/:invoiceId')
  @RequirePermission('invoice:reconcile')
  async reconcile(
    @CurrentContext() ctx: RequestContext,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: ReconcileInvoiceDto,
  ) {
    return { data: await this.reconciliation.reconcile(ctx, invoiceId, dto) };
  }
}
