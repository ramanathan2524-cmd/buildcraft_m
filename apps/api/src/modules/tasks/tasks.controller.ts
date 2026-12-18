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
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { AddChecklistItemDto, UpdateChecklistItemDto } from './dto/checklist.dto';
import { AddTaskCommentDto, EditTaskCommentDto } from './dto/comment.dto';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get('me')
  @RequirePermission('task:read')
  async mine(@CurrentContext() ctx: RequestContext) {
    return { data: await this.tasks.listAssignedToMe(ctx) };
  }

  @Get()
  @RequirePermission('task:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.tasks.listForProject(ctx, projectId) };
  }

  @Post()
  @RequirePermission('task:create')
  async create(
    @CurrentContext() ctx: RequestContext,
    @Body() dto: CreateTaskDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return { data: await this.tasks.create(ctx, dto, idempotencyKey) };
  }

  @Get('analytics')
  @RequirePermission('task:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.tasks.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('task:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.tasks.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('task:update')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.tasks.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/checklist')
  @RequirePermission('task:update')
  async addChecklistItem(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: AddChecklistItemDto,
  ) {
    return { data: await this.tasks.addChecklistItem(ctx, id, dto.text) };
  }

  @Patch(':id/checklist/:itemId')
  @RequirePermission('task:update')
  async setChecklistDone(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateChecklistItemDto,
  ) {
    return { data: await this.tasks.setChecklistItemDone(ctx, id, itemId, dto.done) };
  }

  // Comments: a read-level collaboration thread, so task:read (not task:update)
  // — field workers, who lack task:update, can still discuss their work.
  @Get(':id/comments')
  @RequirePermission('task:read')
  async listComments(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.tasks.listComments(ctx, id) };
  }

  @Post(':id/comments')
  @RequirePermission('task:read')
  async addComment(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: AddTaskCommentDto,
  ) {
    return { data: await this.tasks.addComment(ctx, id, dto.body) };
  }

  @Patch(':id/comments/:commentId')
  @RequirePermission('task:read')
  async editComment(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: EditTaskCommentDto,
  ) {
    return { data: await this.tasks.editComment(ctx, id, commentId, dto.body) };
  }
}
