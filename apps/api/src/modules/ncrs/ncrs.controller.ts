import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateNcrDto, UpdateNcrDto } from './dto/ncrs.dto';
import { NcrsService } from './ncrs.service';

@Controller('ncrs')
export class NcrsController {
  constructor(private readonly ncrs: NcrsService) {}

  @Get()
  @RequirePermission('ncr:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.ncrs.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('ncr:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateNcrDto) {
    return { data: await this.ncrs.create(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('ncr:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.ncrs.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('ncr:update')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateNcrDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.ncrs.update(ctx, id, dto, Number(ifMatch)) };
  }
}
