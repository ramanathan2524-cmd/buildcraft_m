import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { GenerateReportDto, UpdateReportDto } from './dto/daily-report.dto';
import { DailyReportsService } from './daily-reports.service';

@Controller('daily-reports')
export class DailyReportsController {
  constructor(private readonly reports: DailyReportsService) {}

  @Get()
  @RequirePermission('report:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.reports.list(ctx, projectId) };
  }

  @Post('generate')
  @RequirePermission('report:create')
  async generate(@CurrentContext() ctx: RequestContext, @Body() dto: GenerateReportDto) {
    return { data: await this.reports.generate(ctx, dto) };
  }

  @Get('coverage')
  @RequirePermission('report:read')
  async coverage(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('days') days?: string,
  ) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.reports.coverage(ctx, projectId, days ? Number(days) : 30) };
  }

  @Get(':id')
  @RequirePermission('report:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.reports.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('report:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateReportDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.reports.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/submit')
  @RequirePermission('report:submit')
  async submit(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.reports.submit(ctx, id, Number(ifMatch)) };
  }
}
