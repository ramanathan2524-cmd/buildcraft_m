import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ReserveMediaDto } from './dto/reserve-media.dto';
import { FinalizeMediaDto } from './dto/finalize-media.dto';
import { MediaService } from './media.service';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('reserve')
  @RequirePermission('media:create')
  async reserve(@CurrentContext() ctx: RequestContext, @Body() dto: ReserveMediaDto) {
    return { data: await this.media.reserve(ctx, dto) };
  }

  @Post(':id/finalize')
  @RequirePermission('media:create')
  async finalize(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: FinalizeMediaDto,
  ) {
    return { data: await this.media.finalize(ctx, id, dto) };
  }

  @Get('mine')
  @RequirePermission('media:read')
  async mine(@CurrentContext() ctx: RequestContext) {
    return { data: await this.media.listMine(ctx) };
  }

  @Get()
  @RequirePermission('media:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.media.listForProject(ctx, projectId) };
  }

  @Get(':id/download')
  @RequirePermission('media:read')
  async download(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.media.downloadUrl(ctx, id) };
  }
}
