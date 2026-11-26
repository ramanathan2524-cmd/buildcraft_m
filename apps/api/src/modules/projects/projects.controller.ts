import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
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
}
