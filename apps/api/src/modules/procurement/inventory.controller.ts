import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ConsumeDto, CreateGrnDto, CreatePoDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@Controller()
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  // --- Purchase orders ---
  @Get('purchase-orders')
  @RequirePermission('po:read')
  async listPos(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inventory.listPos(ctx, projectId) };
  }

  @Post('purchase-orders')
  @RequirePermission('po:create')
  async createPo(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePoDto) {
    return { data: await this.inventory.createPo(ctx, dto) };
  }

  @Get('purchase-orders/analytics')
  @RequirePermission('po:read')
  async poAnalytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.inventory.poAnalytics(ctx, projectId) };
  }

  @Get('purchase-orders/:id')
  @RequirePermission('po:read')
  async getPo(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.inventory.getPo(ctx, id) };
  }

  @Post('purchase-orders/:id/issue')
  @RequirePermission('po:create')
  async issuePo(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.inventory.issuePo(ctx, id, Number(ifMatch)) };
  }

  @Post('purchase-orders/:id/receipts')
  @RequirePermission('grn:create')
  async createGrn(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateGrnDto) {
    return { data: await this.inventory.createGrn(ctx, id, dto) };
  }

  // --- Vendor portal share link (mint/revoke) ---
  @Post('purchase-orders/:id/share')
  @RequirePermission('po:create')
  async sharePo(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.inventory.createPoShareLink(ctx, id) };
  }

  @Delete('purchase-orders/:id/share')
  @RequirePermission('po:create')
  async revokePoShare(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.inventory.revokePoShareLink(ctx, id);
    return { data: { revoked: true as const } };
  }

  // --- Vendor-wide portal link (mint/revoke) ---
  @Post('vendors/:id/share')
  @RequirePermission('vendor:manage')
  async shareVendor(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.inventory.createVendorShareLink(ctx, id) };
  }

  @Delete('vendors/:id/share')
  @RequirePermission('vendor:manage')
  async revokeVendorShare(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.inventory.revokeVendorShareLink(ctx, id);
    return { data: { revoked: true as const } };
  }

  // --- Inventory ---
  @Get('inventory')
  @RequirePermission('inventory:read')
  async balances(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inventory.balances(ctx, projectId) };
  }

  @Get('inventory/analytics')
  @RequirePermission('inventory:read')
  async inventoryAnalytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inventory.analytics(ctx, projectId) };
  }

  @Get('inventory/ledger')
  @RequirePermission('inventory:read')
  async ledger(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('item') item?: string,
  ) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inventory.ledger(ctx, projectId, item) };
  }

  @Post('inventory/consume')
  @RequirePermission('inventory:consume')
  async consume(@CurrentContext() ctx: RequestContext, @Body() dto: ConsumeDto) {
    return { data: await this.inventory.consume(ctx, dto) };
  }
}
