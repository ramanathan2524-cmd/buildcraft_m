import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Put, Query } from '@nestjs/common';
import { versionOf } from '../../common/db/tenant-helpers';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateQuoteCheckDto, SaveQuoteCheckDto } from './quote-checks.dto';
import { QuoteChecksService } from './quote-checks.service';

@Controller('quote-checks')
export class QuoteChecksController {
  constructor(private readonly checks: QuoteChecksService) {}

  @Get() @RequirePermission('rfq:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.checks.list(ctx, projectId) };
  }

  @Post() @RequirePermission('rfq:quote')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateQuoteCheckDto) { return { data: await this.checks.create(ctx, dto) }; }

  @Put(':id') @RequirePermission('rfq:quote')
  async save(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SaveQuoteCheckDto, @Headers('if-match') ifMatch?: string) {
    return { data: await this.checks.save(ctx, id, dto, versionOf(ifMatch)) };
  }

  @Delete(':id') @RequirePermission('rfq:quote')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.checks.remove(ctx, id) }; }
}
