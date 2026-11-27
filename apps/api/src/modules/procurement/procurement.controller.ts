import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateMrDto, CreateVendorDto, DecideMrDto } from './dto/procurement.dto';
import { ProcurementService } from './procurement.service';

@Controller()
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}

  // --- Vendors ---
  @Get('vendors')
  @RequirePermission('vendor:read')
  async listVendors(@CurrentContext() ctx: RequestContext) {
    return { data: await this.procurement.listVendors(ctx) };
  }

  @Post('vendors')
  @RequirePermission('vendor:manage')
  async createVendor(@CurrentContext() ctx: RequestContext, @Body() dto: CreateVendorDto) {
    return { data: await this.procurement.createVendor(ctx, dto) };
  }

  // --- Material requests ---
  @Get('material-requests')
  @RequirePermission('mr:read')
  async listMrs(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.procurement.listMrs(ctx, projectId) };
  }

  @Post('material-requests')
  @RequirePermission('mr:create')
  async createMr(@CurrentContext() ctx: RequestContext, @Body() dto: CreateMrDto) {
    return { data: await this.procurement.createMr(ctx, dto) };
  }

  @Get('material-requests/:id')
  @RequirePermission('mr:read')
  async getMr(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.procurement.getMr(ctx, id) };
  }

  @Post('material-requests/:id/submit')
  @RequirePermission('mr:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.procurement.submitMr(ctx, id, Number(ifMatch)) };
  }

  @Post('material-requests/:id/approve')
  @RequirePermission('mr:approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.procurement.approveMr(ctx, id, Number(ifMatch)) };
  }

  @Post('material-requests/:id/reject')
  @RequirePermission('mr:approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideMrDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.procurement.rejectMr(ctx, id, dto, Number(ifMatch)) };
  }
}
