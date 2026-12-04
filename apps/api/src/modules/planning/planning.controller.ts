import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  BaselineDto,
  CreateActivityDto,
  CreateDependencyDto,
  CreateResourceDto,
  UpdateActivityDto,
  UpdateResourceDto,
} from './dto/planning.dto';
import { PlanningService } from './planning.service';

@Controller('planning')
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}

  // --- Activities --------------------------------------------------------
  @Get('activities')
  @RequirePermission('schedule:read')
  async listActivities(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.planning.listActivities(ctx, projectId) };
  }

  @Post('projects/:projectId/activities')
  @RequirePermission('schedule:write')
  async createActivity(@CurrentContext() ctx: RequestContext, @Param('projectId') projectId: string, @Body() dto: CreateActivityDto) {
    return { data: await this.planning.createActivity(ctx, projectId, dto) };
  }

  @Patch('activities/:id')
  @RequirePermission('schedule:write')
  async updateActivity(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateActivityDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.planning.updateActivity(ctx, id, dto, Number(ifMatch)) };
  }

  @Delete('activities/:id')
  @RequirePermission('schedule:write')
  async deleteActivity(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.planning.deleteActivity(ctx, id) };
  }

  // --- Resources on an activity -----------------------------------------
  @Get('activities/:id/resources')
  @RequirePermission('schedule:read')
  async listResources(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.planning.listResources(ctx, id) };
  }

  @Post('activities/:id/resources')
  @RequirePermission('schedule:write')
  async addResource(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateResourceDto) {
    return { data: await this.planning.addResource(ctx, id, dto) };
  }

  // --- Dependencies ------------------------------------------------------
  @Post('projects/:projectId/dependencies')
  @RequirePermission('schedule:write')
  async addDependency(@CurrentContext() ctx: RequestContext, @Param('projectId') projectId: string, @Body() dto: CreateDependencyDto) {
    return { data: await this.planning.addDependency(ctx, projectId, dto) };
  }

  @Delete('dependencies/:id')
  @RequirePermission('schedule:write')
  async removeDependency(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.planning.removeDependency(ctx, id) };
  }

  @Patch('resources/:id')
  @RequirePermission('schedule:write')
  async updateResource(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateResourceDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.planning.updateResource(ctx, id, dto, Number(ifMatch)) };
  }

  @Delete('resources/:id')
  @RequirePermission('schedule:write')
  async removeResource(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.planning.removeResource(ctx, id) };
  }

  // --- Computed schedule + baseline -------------------------------------
  @Get('projects/:projectId/schedule')
  @RequirePermission('schedule:read')
  async schedule(@CurrentContext() ctx: RequestContext, @Param('projectId') projectId: string, @Query('start') start?: string) {
    return { data: await this.planning.schedule(ctx, projectId, start) };
  }

  @Post('projects/:projectId/baseline')
  @RequirePermission('schedule:baseline')
  async baseline(@CurrentContext() ctx: RequestContext, @Param('projectId') projectId: string, @Body() dto: BaselineDto) {
    return { data: await this.planning.setBaseline(ctx, projectId, dto) };
  }
}
