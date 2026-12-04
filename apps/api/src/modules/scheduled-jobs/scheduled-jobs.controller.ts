import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { UpsertJobDto } from './dto/scheduled-jobs.dto';
import { ScheduledJobsService } from './scheduled-jobs.service';

@Controller('scheduled-jobs')
export class ScheduledJobsController {
  constructor(private readonly jobs: ScheduledJobsService) {}

  @Get()
  @RequirePermission('jobs:manage')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.jobs.list(ctx) };
  }

  @Put()
  @RequirePermission('jobs:manage')
  async upsert(@CurrentContext() ctx: RequestContext, @Body() dto: UpsertJobDto) {
    return { data: await this.jobs.upsert(ctx, dto) };
  }

  @Post('tick')
  @RequirePermission('jobs:run')
  async tick(@CurrentContext() ctx: RequestContext) {
    return { data: await this.jobs.tick(ctx) };
  }
}
