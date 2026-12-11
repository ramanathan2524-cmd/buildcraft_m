import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  AddRfqItemDto,
  AddRfqVendorDto,
  AwardRfqDto,
  CreateRfqDto,
  RecordQuotationDto,
} from './dto/rfqs.dto';
import { RfqsService } from './rfqs.service';

@Controller('rfqs')
export class RfqsController {
  constructor(private readonly rfqs: RfqsService) {}

  @Get()
  @RequirePermission('rfq:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.rfqs.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('rfq:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateRfqDto) {
    return { data: await this.rfqs.create(ctx, dto) };
  }

  // --- Literal-prefixed routes (declared before :id so they are not shadowed) ---
  @Delete('items/:itemId')
  @RequirePermission('rfq:manage')
  async removeItem(@CurrentContext() ctx: RequestContext, @Param('itemId') itemId: string) {
    return { data: await this.rfqs.removeItem(ctx, itemId) };
  }

  @Delete('vendors/:rfqVendorId')
  @RequirePermission('rfq:manage')
  async removeVendor(@CurrentContext() ctx: RequestContext, @Param('rfqVendorId') rfqVendorId: string) {
    return { data: await this.rfqs.removeVendor(ctx, rfqVendorId) };
  }

  @Post('quotations/:quotationId/withdraw')
  @RequirePermission('rfq:quote')
  async withdrawQuotation(@CurrentContext() ctx: RequestContext, @Param('quotationId') quotationId: string) {
    return { data: await this.rfqs.withdrawQuotation(ctx, quotationId) };
  }

  @Get('analytics')
  @RequirePermission('rfq:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.rfqs.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('rfq:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.rfqs.get(ctx, id) };
  }

  @Post(':id/items')
  @RequirePermission('rfq:manage')
  async addItem(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddRfqItemDto) {
    return { data: await this.rfqs.addItem(ctx, id, dto) };
  }

  @Post(':id/vendors')
  @RequirePermission('rfq:manage')
  async addVendor(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddRfqVendorDto) {
    return { data: await this.rfqs.addVendor(ctx, id, dto) };
  }

  @Post(':id/send')
  @RequirePermission('rfq:manage')
  async send(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.rfqs.send(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/cancel')
  @RequirePermission('rfq:manage')
  async cancel(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.rfqs.cancel(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/quotations')
  @RequirePermission('rfq:quote')
  async recordQuotation(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: RecordQuotationDto) {
    return { data: await this.rfqs.recordQuotation(ctx, id, dto) };
  }

  @Post(':id/award')
  @RequirePermission('rfq:manage')
  async award(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: AwardRfqDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.rfqs.award(ctx, id, dto, Number(ifMatch)) };
  }
}
