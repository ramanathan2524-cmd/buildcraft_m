import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  ApproveInspectionDto,
  CreateInspectionDto,
  CreateTemplateDto,
  RespondItemDto,
} from './dto/inspection.dto';
import { InspectionsService } from './inspections.service';

@Controller('inspections')
export class InspectionsController {
  constructor(private readonly inspections: InspectionsService) {}

  // --- Templates (declared before :id routes) ---
  @Get('templates')
  @RequirePermission('inspection:read')
  async listTemplates(@CurrentContext() ctx: RequestContext) {
    return { data: await this.inspections.listTemplates(ctx) };
  }

  @Post('templates')
  @RequirePermission('inspection:approve')
  async createTemplate(@CurrentContext() ctx: RequestContext, @Body() dto: CreateTemplateDto) {
    return { data: await this.inspections.createTemplate(ctx, dto) };
  }

  // --- Inspections ---
  @Get()
  @RequirePermission('inspection:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inspections.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('inspection:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateInspectionDto) {
    return { data: await this.inspections.create(ctx, dto) };
  }

  // Quality analytics — literal path declared before ':id'.
  @Get('analytics')
  @RequirePermission('inspection:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.inspections.analytics(ctx, projectId) };
  }

  @Patch(':id/items/:itemId')
  @RequirePermission('inspection:update')
  async respond(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: RespondItemDto,
  ) {
    return { data: await this.inspections.respondItem(ctx, id, itemId, dto) };
  }

  @Post(':id/submit')
  @RequirePermission('inspection:update')
  async submit(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.inspections.submit(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/approve')
  @RequirePermission('inspection:approve')
  async approve(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: ApproveInspectionDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.inspections.approve(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/reinspect')
  @RequirePermission('inspection:create')
  async reinspect(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.inspections.reinspect(ctx, id) };
  }

  @Get(':id')
  @RequirePermission('inspection:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.inspections.get(ctx, id) };
  }
}
