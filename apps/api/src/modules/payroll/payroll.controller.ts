import { Body, Controller, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreatePayrollRunDto, UpsertWageRateDto } from './dto/payroll.dto';
import { PayrollService } from './payroll.service';

@Controller('payroll/wage-rates')
export class WageRatesController {
  constructor(private readonly payroll: PayrollService) {}

  @Get()
  @RequirePermission('payroll:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.payroll.listWageRates(ctx) };
  }

  @Put(':userId')
  @RequirePermission('payroll:manage')
  async upsert(@CurrentContext() ctx: RequestContext, @Param('userId') userId: string, @Body() dto: UpsertWageRateDto) {
    return { data: await this.payroll.upsertWageRate(ctx, userId, dto) };
  }
}

@Controller('payroll-runs')
export class PayrollRunsController {
  constructor(private readonly payroll: PayrollService) {}

  @Get()
  @RequirePermission('payroll:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.payroll.listRuns(ctx) };
  }

  @Post()
  @RequirePermission('payroll:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePayrollRunDto) {
    return { data: await this.payroll.createRun(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('payroll:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.payroll.getRun(ctx, id) };
  }

  @Post(':id/regenerate')
  @RequirePermission('payroll:manage')
  async regenerate(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.payroll.regenerate(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/approve')
  @RequirePermission('payroll:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.payroll.approve(ctx, id, Number(ifMatch)) };
  }

  @Get(':id/export')
  @RequirePermission('payroll:read')
  async exportCsv(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.payroll.exportCsv(ctx, id) };
  }
}
