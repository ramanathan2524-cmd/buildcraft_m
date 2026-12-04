import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AddProjectMemberDto } from './dto/add-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @RequirePermission('project:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.projects.list(ctx) };
  }

  @Post()
  @RequirePermission('project:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateProjectDto) {
    return { data: await this.projects.create(ctx, dto) };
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
