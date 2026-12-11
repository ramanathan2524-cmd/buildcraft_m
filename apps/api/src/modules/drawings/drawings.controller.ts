import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateDrawingDto, CreateRevisionDto } from './dto/drawings.dto';
import { DrawingsService } from './drawings.service';

@Controller('drawings')
export class DrawingsController {
  constructor(private readonly drawings: DrawingsService) {}

  @Get()
  @RequirePermission('drawing:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.drawings.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('drawing:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateDrawingDto) {
    return { data: await this.drawings.create(ctx, dto) };
  }

  // The controlled-document register — literal path declared before ':id'.
  @Get('register')
  @RequirePermission('drawing:read')
  async register(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.drawings.register(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('drawing:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.drawings.get(ctx, id) };
  }

  @Post(':id/revisions')
  @RequirePermission('drawing:create')
  async addRevision(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: CreateRevisionDto,
  ) {
    return { data: await this.drawings.addRevision(ctx, id, dto) };
  }

  @Post(':id/revisions/:revId/approve')
  @RequirePermission('drawing:approve')
  async approve(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('revId') revId: string,
  ) {
    return { data: await this.drawings.approveRevision(ctx, id, revId) };
  }
}
