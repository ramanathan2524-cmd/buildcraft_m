import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ActDto, CreateApprovalRequestDto, CreateWorkflowDto } from './dto/approvals.dto';
import { ApprovalsService } from './approvals.service';

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get('workflows')
  @RequirePermission('approval:read')
  async listWorkflows(@CurrentContext() ctx: RequestContext) {
    return { data: await this.approvals.listWorkflows(ctx) };
  }

  @Post('workflows')
  @RequirePermission('workflow:manage')
  async createWorkflow(@CurrentContext() ctx: RequestContext, @Body() dto: CreateWorkflowDto) {
    return { data: await this.approvals.createWorkflow(ctx, dto) };
  }

  @Get('inbox')
  @RequirePermission('approval:read')
  async inbox(@CurrentContext() ctx: RequestContext) {
    return { data: await this.approvals.inbox(ctx) };
  }

  @Get('analytics')
  @RequirePermission('approval:read')
  async analytics(@CurrentContext() ctx: RequestContext) {
    return { data: await this.approvals.analytics(ctx) };
  }

  @Post('requests')
  @RequirePermission('approval:create')
  async createRequest(@CurrentContext() ctx: RequestContext, @Body() dto: CreateApprovalRequestDto) {
    return { data: await this.approvals.createRequest(ctx, dto) };
  }

  @Get('requests/:id')
  @RequirePermission('approval:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.approvals.get(ctx, id) };
  }

  @Post('requests/:id/act')
  @RequirePermission('approval:read')
  async act(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: ActDto) {
    return { data: await this.approvals.act(ctx, id, dto) };
  }
}
