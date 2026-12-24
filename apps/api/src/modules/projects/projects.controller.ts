import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddProjectMemberDto } from './dto/add-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProgressDto } from './dto/update-progress.dto';
import { ProjectSummaryService } from './project-summary.service';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService, private readonly summaries: ProjectSummaryService) {}

  @Get()
  @RequirePermission('project:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.projects.list(ctx) };
  }

  /**
   * Only the projects the caller is an active member of — the mobile worker
   * view. Intentionally NOT gated by `project:read`: a field worker lacks that
   * org-wide permission, yet must see the projects they are assigned to. Project
   * membership is itself the authorization, and the result is self-scoped to the
   * caller, so it exposes nothing beyond their own assignments. Requires an
   * active org (X-Org-Id + membership, enforced by the tenant guard).
   */
  @Get('mine')
  async listMine(@CurrentContext() ctx: RequestContext) {
    return { data: await this.projects.listMine(ctx) };
  }

  @Post()
  @RequirePermission('project:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateProjectDto) {
    return { data: await this.projects.create(ctx, dto) };
  }

  @Get(':id/summary')
  @RequirePermission('project:read')
  async summary(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.summaries.get(ctx, id) };
  }

  @Post(':id/progress')
  @RequirePermission('report:create')
  async updateProgress(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: UpdateProgressDto) {
    return { data: await this.summaries.update(ctx, id, dto) };
  }

  @Get(':id/members')
  @RequirePermission('project:read')
  async listMembers(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.projects.listMembers(ctx, id) };
  }

  @Post(':id/members')
  @RequirePermission('project:members')
  async addMember(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddProjectMemberDto) {
    return { data: await this.projects.addMember(ctx, id, dto) };
  }

  @Delete(':id/members/:userId')
  @RequirePermission('project:members')
  async removeMember(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    await this.projects.removeMember(ctx, id, userId);
    return { data: { ok: true } };
  }
}
