import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  AddRatesDto, CreateParcelDto, FeasibilityQueryDto, ImportParcelsDto, SiteLocationDto, UpdateParcelDto, VerifyParcelDto,
} from './dto/land.dto';
import { LandService } from './land.service';

@Controller('land')
export class LandController {
  constructor(private readonly land: LandService) {}

  @Get('parcels')
  @RequirePermission('land:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('q') q?: string, @Query('bbox') bbox?: string) {
    return { data: await this.land.list(ctx, { q, bbox }) };
  }

  @Post('parcels')
  @RequirePermission('land:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateParcelDto) {
    return { data: await this.land.create(ctx, dto) };
  }

  @Post('parcels/import')
  @RequirePermission('land:manage')
  async import(@CurrentContext() ctx: RequestContext, @Body() dto: ImportParcelsDto) {
    return { data: await this.land.importParcels(ctx, dto.parcels) };
  }

  @Get('parcels/:id')
  @RequirePermission('land:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.land.get(ctx, id) };
  }

  @Patch('parcels/:id')
  @RequirePermission('land:manage')
  async update(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: UpdateParcelDto) {
    return { data: await this.land.update(ctx, id, dto) };
  }

  @Delete('parcels/:id')
  @RequirePermission('land:manage')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.land.remove(ctx, id);
    return { data: { ok: true } };
  }

  @Post('parcels/:id/verify')
  @RequirePermission('land:manage')
  async verify(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: VerifyParcelDto) {
    return { data: await this.land.verify(ctx, id, dto) };
  }

  @Get('parcels/:id/feasibility')
  @RequirePermission('land:read')
  async feasibility(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Query() q: FeasibilityQueryDto) {
    return { data: await this.land.feasibility(ctx, id, q) };
  }

  @Get('rates')
  @RequirePermission('land:read')
  async rates(@CurrentContext() ctx: RequestContext) {
    return { data: await this.land.listRates(ctx) };
  }

  @Post('rates')
  @RequirePermission('land:manage')
  async addRates(@CurrentContext() ctx: RequestContext, @Body() dto: AddRatesDto) {
    return { data: await this.land.addRates(ctx, dto.rates) };
  }

  @Delete('rates/:id')
  @RequirePermission('land:manage')
  async removeRate(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.land.removeRate(ctx, id);
    return { data: { ok: true } };
  }

  /** Project sites that have a location, for the map. */
  @Get('sites')
  @RequirePermission('project:read')
  async sites(@CurrentContext() ctx: RequestContext) {
    return { data: await this.land.listSites(ctx) };
  }

  @Post('sites')
  @RequirePermission('project:update')
  async setSite(@CurrentContext() ctx: RequestContext, @Body() dto: SiteLocationDto) {
    return { data: await this.land.setSite(ctx, dto) };
  }
}
