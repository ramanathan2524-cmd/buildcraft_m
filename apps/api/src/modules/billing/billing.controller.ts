import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { BillingService } from './billing.service';
import {
  CreateInvoiceDto,
  CreatePaymentDto,
  DecideDto,
  UpdateInvoiceDto,
} from './dto/billing.dto';

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  // --- Invoices ----------------------------------------------------------
  @Get('invoices')
  @RequirePermission('invoice:read')
  async listInvoices(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.billing.listInvoices(ctx, projectId) };
  }

  @Post('invoices')
  @RequirePermission('invoice:create')
  async createInvoice(@CurrentContext() ctx: RequestContext, @Body() dto: CreateInvoiceDto) {
    return { data: await this.billing.createInvoice(ctx, dto) };
  }

  @Get('tax-summary')
  @RequirePermission('invoice:read')
  async taxSummary(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.billing.taxSummary(ctx, projectId) };
  }

  @Get('aging')
  @RequirePermission('invoice:read')
  async aging(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.billing.aging(ctx, projectId) };
  }

  @Get('invoices/:id')
  @RequirePermission('invoice:read')
  async getInvoice(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.billing.getInvoice(ctx, id) };
  }

  @Patch('invoices/:id')
  @RequirePermission('invoice:create')
  async updateInvoice(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.billing.updateInvoice(ctx, id, dto, Number(ifMatch)) };
  }

  @Post('invoices/:id/submit')
  @RequirePermission('invoice:create')
  async submitInvoice(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.billing.submitInvoice(ctx, id, Number(ifMatch)) };
  }

  @Post('invoices/:id/approve')
  @RequirePermission('invoice:approve')
  async approveInvoice(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.billing.approveInvoice(ctx, id, Number(ifMatch)) };
  }

  @Post('invoices/:id/reject')
  @RequirePermission('invoice:approve')
  async rejectInvoice(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.billing.rejectInvoice(ctx, id, dto, Number(ifMatch)) };
  }

  // --- Payments ----------------------------------------------------------
  @Get('payments')
  @RequirePermission('payment:read')
  async listPayments(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.billing.listPayments(ctx, projectId) };
  }

  @Post('payments')
  @RequirePermission('payment:create')
  async createPayment(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePaymentDto) {
    return { data: await this.billing.createPayment(ctx, dto) };
  }

  @Post('payments/:id/submit')
  @RequirePermission('payment:create')
  async submitPayment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.billing.submitPayment(ctx, id, Number(ifMatch)) };
  }

  @Post('payments/:id/approve')
  @RequirePermission('payment:approve')
  async approvePayment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.billing.approvePayment(ctx, id, Number(ifMatch)) };
  }

  @Post('payments/:id/reject')
  @RequirePermission('payment:approve')
  async rejectPayment(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.billing.rejectPayment(ctx, id, dto, Number(ifMatch)) };
  }
}
