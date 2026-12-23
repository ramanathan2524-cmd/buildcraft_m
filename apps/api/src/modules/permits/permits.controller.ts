import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreatePermitDto, SavePermitDto, StartPermitsDto } from './dto/permits.dto';
import { PermitsService } from './permits.service';

/** Government approvals for a project. Every change returns the project's full list. */
@Controller('permits')
export class PermitsController {
  constructor(private readonly permits: PermitsService) {}

  @Get()
  @RequirePermission('drawing:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.permits.list(ctx, projectId) };
  }

  @Post('start')
  @RequirePermission('drawing:create')
  async start(@CurrentContext() ctx: RequestContext, @Body() dto: StartPermitsDto) {
    return { data: await this.permits.start(ctx, dto) };
  }

  @Post()
  @RequirePermission('drawing:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreatePermitDto) {
    return { data: await this.permits.create(ctx, dto) };
  }

  @Put(':id')
  @RequirePermission('drawing:create')
  async save(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SavePermitDto, @Headers('if-match') ifMatch?: string) {
    return { data: await this.permits.save(ctx, id, dto, Number(ifMatch)) };
  }

  @Delete(':id')
  @RequirePermission('drawing:create')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.permits.remove(ctx, id) };
  }
}
