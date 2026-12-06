import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AnswerRfiDto, CreateRfiDto, UpdateRfiDto } from './dto/rfis.dto';
import { RfisService } from './rfis.service';

@Controller('rfis')
export class RfisController {
  constructor(private readonly rfis: RfisService) {}

  @Get()
  @RequirePermission('rfi:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.rfis.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('rfi:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateRfiDto) {
    return { data: await this.rfis.create(ctx, dto) };
  }

  // The actionable worklist — literal path declared before ':id'.
  @Get('response-due')
  @RequirePermission('rfi:read')
  async responseDue(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('scope') scope?: string,
  ) {
    return { data: await this.rfis.responseDue(ctx, { projectId, scope }) };
  }

  @Get(':id')
  @RequirePermission('rfi:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.rfis.get(ctx, id) };
  }

  @Post(':id/answer')
  @RequirePermission('rfi:answer')
  async answer(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: AnswerRfiDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.rfis.answer(ctx, id, dto, Number(ifMatch)) };
  }

  @Patch(':id')
  @RequirePermission('rfi:update')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateRfiDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.rfis.update(ctx, id, dto, Number(ifMatch)) };
  }
}
