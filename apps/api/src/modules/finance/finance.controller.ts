import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  CreateCostCodeDto,
  CreateExpenseDto,
  DecideExpenseDto,
  SetBudgetLineDto,
  UpdateExpenseDto,
} from './dto/finance.dto';
import { FinanceService } from './finance.service';

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('cost-codes')
  @RequirePermission('finance:read')
  async listCostCodes(@CurrentContext() ctx: RequestContext) {
    return { data: await this.finance.listCostCodes(ctx) };
  }

  @Post('cost-codes')
  @RequirePermission('finance:manage')
  async createCostCode(@CurrentContext() ctx: RequestContext, @Body() dto: CreateCostCodeDto) {
    return { data: await this.finance.createCostCode(ctx, dto) };
  }

  @Put('budget')
  @RequirePermission('finance:manage')
  async setBudget(@CurrentContext() ctx: RequestContext, @Body() dto: SetBudgetLineDto) {
    return { data: await this.finance.setBudgetLine(ctx, dto) };
  }

  @Get('budget-vs-actual')
  @RequirePermission('finance:read')
  async budgetVsActual(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.finance.budgetVsActual(ctx, projectId) };
  }

  @Get('budget-health')
  @RequirePermission('finance:read')
  async budgetHealth(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('near') near?: string,
  ) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.finance.budgetHealth(ctx, projectId, near) };
  }

  @Get('summary')
  @RequirePermission('finance:read')
  async summary(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.finance.projectFinancialSummary(ctx, projectId) };
  }

  @Get('gst-position')
  @RequirePermission('finance:read')
  async gstPosition(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.finance.gstPosition(ctx, projectId) };
  }

  @Get('expenses')
  @RequirePermission('expense:read')
  async listExpenses(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.finance.listExpenses(ctx, projectId) };
  }

  @Post('expenses')
  @RequirePermission('expense:create')
  async createExpense(@CurrentContext() ctx: RequestContext, @Body() dto: CreateExpenseDto) {
    return { data: await this.finance.createExpense(ctx, dto) };
  }

  @Get('expenses/:id')
  @RequirePermission('expense:read')
  async getExpense(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.finance.getExpense(ctx, id) };
  }

  @Patch('expenses/:id')
  @RequirePermission('expense:create')
  async updateExpense(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateExpenseDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.finance.updateExpense(ctx, id, dto, Number(ifMatch)) };
  }

  @Post('expenses/:id/submit')
  @RequirePermission('expense:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.finance.submitExpense(ctx, id, Number(ifMatch)) };
  }

  @Post('expenses/:id/approve')
  @RequirePermission('expense:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.finance.approveExpense(ctx, id, Number(ifMatch)) };
  }

  @Post('expenses/:id/reject')
  @RequirePermission('expense:approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideExpenseDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.finance.rejectExpense(ctx, id, dto, Number(ifMatch)) };
  }

  @Post('expenses/:id/reverse')
  @RequirePermission('finance:manage')
  async reverse(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.finance.reverseExpense(ctx, id) };
  }
}
