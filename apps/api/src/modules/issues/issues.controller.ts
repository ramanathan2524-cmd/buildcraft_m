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
import { CreateIssueDto } from './dto/create-issue.dto';
import { UpdateIssueDto } from './dto/update-issue.dto';
import { IssuesService } from './issues.service';

@Controller('issues')
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get('me')
  @RequirePermission('issue:read')
  async mine(@CurrentContext() ctx: RequestContext) {
    return { data: await this.issues.listAssignedToMe(ctx) };
  }

  @Get()
  @RequirePermission('issue:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.issues.listForProject(ctx, projectId) };
  }

  @Post()
  @RequirePermission('issue:create')
  async create(
    @CurrentContext() ctx: RequestContext,
    @Body() dto: CreateIssueDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return { data: await this.issues.create(ctx, dto, idempotencyKey) };
  }

  @Get('analytics')
  @RequirePermission('issue:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.issues.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('issue:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.issues.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('issue:update')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateIssueDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.issues.update(ctx, id, dto, Number(ifMatch)) };
  }
}
