import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import {
  AddRevisionDto,
  CreateSubmittalDto,
  ReviewRevisionDto,
  UpdateSubmittalDto,
} from './dto/submittals.dto';
import { SubmittalsService } from './submittals.service';

@Controller('submittals')
export class SubmittalsController {
  constructor(private readonly submittals: SubmittalsService) {}

  @Get()
  @RequirePermission('submittal:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.submittals.list(ctx, projectId) };
  }

  @Post()
  @RequirePermission('submittal:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateSubmittalDto) {
    return { data: await this.submittals.create(ctx, dto) };
  }

  // --- Revision transitions (declared before :id so the literal path wins) -
  @Post('revisions/:revisionId/submit')
  @RequirePermission('submittal:create')
  async submitRevision(@CurrentContext() ctx: RequestContext, @Param('revisionId') revisionId: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.submittals.submitRevision(ctx, revisionId, Number(ifMatch)) };
  }

  @Post('revisions/:revisionId/review')
  @RequirePermission('submittal:review')
  async reviewRevision(
    @CurrentContext() ctx: RequestContext,
    @Param('revisionId') revisionId: string,
    @Body() dto: ReviewRevisionDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.submittals.reviewRevision(ctx, revisionId, dto, Number(ifMatch)) };
  }

  // The actionable review worklist — literal path declared before ':id'.
  @Get('review-due')
  @RequirePermission('submittal:read')
  async reviewDue(
    @CurrentContext() ctx: RequestContext,
    @Query('projectId') projectId?: string,
    @Query('scope') scope?: string,
  ) {
    return { data: await this.submittals.reviewDue(ctx, { projectId, scope }) };
  }

  // --- A submittal by id (+ its revisions) -------------------------------
  @Get(':id')
  @RequirePermission('submittal:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.submittals.get(ctx, id) };
  }

  @Post(':id/revisions')
  @RequirePermission('submittal:create')
  async addRevision(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: AddRevisionDto) {
    return { data: await this.submittals.addRevision(ctx, id, dto) };
  }

  @Patch(':id')
  @RequirePermission('submittal:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateSubmittalDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.submittals.update(ctx, id, dto, Number(ifMatch)) };
  }
}
