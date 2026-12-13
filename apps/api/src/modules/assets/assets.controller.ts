import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateAssetDto, RaiseDefectDto, ResolveDefectDto, UpdateAssetDto } from './dto/assets.dto';
import { AssetsService } from './assets.service';

@Controller('assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  // Literal defect-transition routes are declared before the ':id' routes.
  @Post('defects/:defectId/acknowledge')
  @RequirePermission('asset:defect')
  async acknowledgeDefect(
    @CurrentContext() ctx: RequestContext,
    @Param('defectId') defectId: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.assets.acknowledgeDefect(ctx, defectId, Number(ifMatch)) };
  }

  @Post('defects/:defectId/resolve')
  @RequirePermission('asset:defect')
  async resolveDefect(
    @CurrentContext() ctx: RequestContext,
    @Param('defectId') defectId: string,
    @Body() dto: ResolveDefectDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.assets.resolveDefect(ctx, defectId, dto, Number(ifMatch)) };
  }

  @Post('defects/:defectId/close')
  @RequirePermission('asset:verify')
  async closeDefect(
    @CurrentContext() ctx: RequestContext,
    @Param('defectId') defectId: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.assets.closeDefect(ctx, defectId, Number(ifMatch)) };
  }

  @Get()
  @RequirePermission('asset:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('status') status?: string,
    @Query('projectId') projectId?: string,
  ) {
    return { data: await this.assets.list(ctx, { status, projectId }) };
  }

  @Post()
  @RequirePermission('asset:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateAssetDto) {
    return { data: await this.assets.create(ctx, dto) };
  }

  @Get('analytics')
  @RequirePermission('asset:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.assets.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('asset:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.assets.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('asset:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateAssetDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.assets.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/decommission')
  @RequirePermission('asset:manage')
  async decommission(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.assets.decommission(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/defects')
  @RequirePermission('asset:defect')
  async raiseDefect(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: RaiseDefectDto) {
    return { data: await this.assets.raiseDefect(ctx, id, dto) };
  }

  // QR tag (mint returns the raw token once; the public scan endpoint is separate).
  @Post(':id/qr')
  @RequirePermission('asset:manage')
  async mintQr(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.assets.mintQr(ctx, id) };
  }

  @Delete(':id/qr')
  @RequirePermission('asset:manage')
  async revokeQr(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.assets.revokeQr(ctx, id) };
  }
}
