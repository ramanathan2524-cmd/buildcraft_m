import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateReceiptDto, DecideDto } from './dto/receipts.dto';
import { ReceiptsService } from './receipts.service';

@Controller('receipts')
export class ReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  @Get()
  @RequirePermission('receipt:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.receipts.listReceipts(ctx, projectId) };
  }

  @Get('analytics')
  @RequirePermission('receipt:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.receipts.analytics(ctx, projectId) };
  }

  @Get('bills/:raBillId')
  @RequirePermission('receipt:read')
  async settlement(@CurrentContext() ctx: RequestContext, @Param('raBillId') raBillId: string) {
    return { data: await this.receipts.billSettlement(ctx, raBillId) };
  }

  @Post('bills/:raBillId')
  @RequirePermission('receipt:create')
  async create(@CurrentContext() ctx: RequestContext, @Param('raBillId') raBillId: string, @Body() dto: CreateReceiptDto) {
    return { data: await this.receipts.createReceipt(ctx, raBillId, dto) };
  }

  @Post(':id/submit')
  @RequirePermission('receipt:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.receipts.submitReceipt(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/approve')
  @RequirePermission('receipt:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.receipts.approveReceipt(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reject')
  @RequirePermission('receipt:approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.receipts.rejectReceipt(ctx, id, dto, Number(ifMatch)) };
  }
}
