import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddActivityDto, ConvertLeadDto, CreateLeadDto, SetFollowUpDto, UpdateLeadDto } from './dto/leads.dto';
import { LeadsService } from './leads.service';

@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  // Literal routes before ':id'.
  @Get('pipeline')
  @RequirePermission('lead:read')
  async pipeline(@CurrentContext() ctx: RequestContext) {
    return { data: await this.leads.pipeline(ctx) };
  }

  @Get('follow-ups')
  @RequirePermission('lead:read')
  async followUps(@CurrentContext() ctx: RequestContext, @Query('scope') scope?: string) {
    return { data: await this.leads.followUps(ctx, { scope }) };
  }

  @Get('analytics')
  @RequirePermission('lead:read')
  async analytics(@CurrentContext() ctx: RequestContext) {
    return { data: await this.leads.analytics(ctx) };
  }

  @Get()
  @RequirePermission('lead:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('stage') stage?: string,
    @Query('owner') owner?: string,
  ) {
    return { data: await this.leads.list(ctx, { stage, owner }) };
  }

  @Post()
  @RequirePermission('lead:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateLeadDto) {
    return { data: await this.leads.create(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('lead:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.leads.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('lead:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.leads.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/activities')
  @RequirePermission('lead:manage')
  async addActivity(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddActivityDto) {
    return { data: await this.leads.addActivity(ctx, id, dto) };
  }

  @Put(':id/follow-up')
  @RequirePermission('lead:manage')
  async setFollowUp(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: SetFollowUpDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.leads.setFollowUp(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/convert')
  @RequirePermission('lead:manage')
  async convert(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: ConvertLeadDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.leads.convert(ctx, id, dto, ifMatch ? Number(ifMatch) : undefined) };
  }
}
