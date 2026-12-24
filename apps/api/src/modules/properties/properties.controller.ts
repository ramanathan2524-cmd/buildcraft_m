import { Body, Controller, Delete, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { versionOf } from '../../common/db/tenant-helpers';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { SavePropertyDto } from './properties.dto';
import { PropertiesService } from './properties.service';

/** Holds asking prices and sellers' phone numbers, so reading needs land:manage too. */
@Controller('properties')
export class PropertiesController {
  constructor(private readonly properties: PropertiesService) {}

  @Get() @RequirePermission('land:manage')
  async list(@CurrentContext() ctx: RequestContext) { return { data: await this.properties.list(ctx) }; }

  @Post() @RequirePermission('land:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: SavePropertyDto) { return { data: await this.properties.create(ctx, dto) }; }

  @Put(':id') @RequirePermission('land:manage')
  async save(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SavePropertyDto, @Headers('if-match') v?: string) {
    return { data: await this.properties.save(ctx, id, dto, versionOf(v)) };
  }

  @Delete(':id') @RequirePermission('land:manage')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.properties.remove(ctx, id) }; }
}
