import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ContractorBillsService } from './contractor-bills.service';
import {
  CreateContractorBillDto,
  CreateContractorBillPaymentDto,
  DecideDto,
  UpdateContractorBillDto,
} from './dto/contractor-bills.dto';

@Controller('contractor-bills')
export class ContractorBillsController {
  constructor(private readonly bills: ContractorBillsService) {}

  // --- Bills -------------------------------------------------------------
  @Get()
  @RequirePermission('contractorbill:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.bills.listBills(ctx, projectId) };
  }

  @Post('projects/:projectId')
  @RequirePermission('contractorbill:create')
  async create(@CurrentContext() ctx: RequestContext, @Param('projectId') projectId: string, @Body() dto: CreateContractorBillDto) {
    return { data: await this.bills.createBill(ctx, projectId, dto) };
  }

  // --- Payments (declared before :id bill routes so the literal path wins) -
  @Get('payments')
  @RequirePermission('payment:read')
  async listPayments(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.bills.listPayments(ctx, projectId) };
  }

  @Post('payments/:paymentId/submit')
  @RequirePermission('payment:create')
  async submitPayment(@CurrentContext() ctx: RequestContext, @Param('paymentId') paymentId: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.bills.submitPayment(ctx, paymentId, Number(ifMatch)) };
  }

  @Post('payments/:paymentId/approve')
  @RequirePermission('payment:approve')
  async approvePayment(@CurrentContext() ctx: RequestContext, @Param('paymentId') paymentId: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.bills.approvePayment(ctx, paymentId, Number(ifMatch)) };
  }

  @Post('payments/:paymentId/reject')
  @RequirePermission('payment:approve')
  async rejectPayment(
    @CurrentContext() ctx: RequestContext,
    @Param('paymentId') paymentId: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.bills.rejectPayment(ctx, paymentId, dto, Number(ifMatch)) };
  }

  @Get('analytics')
  @RequirePermission('contractorbill:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.bills.analytics(ctx, projectId) };
  }

  // --- A bill by id (+ its settlement and payments) ----------------------
  @Get(':id')
  @RequirePermission('contractorbill:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.bills.getBill(ctx, id) };
  }

  @Get(':id/settlement')
  @RequirePermission('payment:read')
  async settlement(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.bills.billSettlement(ctx, id) };
  }

  @Post(':id/payments')
  @RequirePermission('payment:create')
  async createPayment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateContractorBillPaymentDto) {
    return { data: await this.bills.createPayment(ctx, id, dto) };
  }

  @Patch(':id')
  @RequirePermission('contractorbill:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateContractorBillDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.bills.updateBill(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/submit')
  @RequirePermission('contractorbill:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.bills.submitBill(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/certify')
  @RequirePermission('contractorbill:certify')
  async certify(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.bills.certifyBill(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reject')
  @RequirePermission('contractorbill:certify')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.bills.rejectBill(ctx, id, dto, Number(ifMatch)) };
  }
}
