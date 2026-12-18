import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { taskAnalytics, type TaskAnalytics, type TaskAnalyticsRow } from './tasks.util';

export interface Task {
  id: string;
  project_id: string;
  activity_id: string | null;
  title: string;
  description: string | null;
  assignee_id: string | null;
  priority: string;
  status: string;
  due_at: string | null;
  version: number;
  created_at: string;
}

export interface ChecklistItem {
  id: string;
  task_id: string;
  text: string;
  done: boolean;
}

export interface TaskComment {
  id: string;
  task_id: string;
  body: string;
  created_by: string | null;
  created_at: string;
  edited_at: string | null;
}

const COMMENT_COLS = `id, task_id, body, created_by, created_at, edited_at`;

const COLS = `id, project_id, activity_id, title, description, assignee_id,
  priority, status, due_at, version, created_at`;

// Allowed status transitions (server-authoritative state machine).
const TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'blocked', 'cancelled'],
  in_progress: ['blocked', 'done', 'cancelled', 'open'],
  blocked: ['in_progress', 'cancelled', 'open'],
  done: ['verified', 'in_progress'],
  verified: ['in_progress'],
  cancelled: ['open'],
};

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class TasksService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isProjectMember(client: PoolClient, projectId: string, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from project_members
             where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  async create(ctx: Ctx, dto: CreateTaskDto, idempotencyKey?: string): Promise<Task> {
    const orgId = this.requireOrg(ctx);
    const canAssign = await this.permissions.has({ orgId, userId: ctx.userId }, 'task:assign');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      // Idempotent replay: return the task created by a prior request with this key.
      if (idempotencyKey) {
        const prior = (
          await client.query(
            `select detail from sync_operations
               where user_id = current_user_id() and client_op_id = $1`,
            [idempotencyKey],
          )
        ).rows[0] as { detail: { taskId: string } } | undefined;
        if (prior?.detail?.taskId) {
          const existing = (
            await client.query(`select ${COLS} from tasks where id = $1`, [prior.detail.taskId])
          ).rows[0] as Task | undefined;
          if (existing) return existing;
        }
      }

      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId)) && !canAssign) {
        throw new ForbiddenException('Not a member of this project');
      }
      if (dto.assigneeId && !(await this.isProjectMember(client, dto.projectId, dto.assigneeId))) {
        throw new BadRequestException('Assignee is not a member of this project');
      }

      const task = (
        await client.query(
          `insert into tasks
             (org_id, project_id, activity_id, title, description, assignee_id, priority, due_at, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, coalesce($6,'medium'), $7, current_user_id())
           returning ${COLS}`,
          [
            dto.projectId,
            dto.activityId ?? null,
            dto.title,
            dto.description ?? null,
            dto.assigneeId ?? null,
            dto.priority ?? null,
            dto.dueAt ?? null,
          ],
        )
      ).rows[0] as Task;

      if (idempotencyKey) {
        await client.query(
          `insert into sync_operations (org_id, user_id, client_op_id, resource_type, status, detail)
             values (current_org_id(), current_user_id(), $1, 'task', 'applied', $2)
           on conflict (user_id, client_op_id) do nothing`,
          [idempotencyKey, JSON.stringify({ taskId: task.id })],
        );
      }
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'task.create', 'task', $1, $2)`,
        [task.id, JSON.stringify(task)],
      );
      return task;
    });
  }

  async listForProject(ctx: Ctx, projectId: string): Promise<Task[]> {
    const orgId = this.requireOrg(ctx);
    const canAssign = await this.permissions.has({ orgId, userId: ctx.userId }, 'task:assign');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, projectId, ctx.userId)) && !canAssign) {
        throw new ForbiddenException('Not a member of this project');
      }
      return (
        await client.query(
          `select ${COLS} from tasks
             where project_id = $1 and deleted_at is null order by created_at desc`,
          [projectId],
        )
      ).rows as Task[];
    });
  }

  /** Task analytics for one project: status/priority mix, completion, overdue pressure. */
  async analytics(ctx: Ctx, projectId: string): Promise<TaskAnalytics> {
    const orgId = this.requireOrg(ctx);
    const canAssign = await this.permissions.has({ orgId, userId: ctx.userId }, 'task:assign');
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, projectId, ctx.userId)) && !canAssign) {
        throw new ForbiddenException('Not a member of this project');
      }
      return (
        await client.query(
          `select status, priority, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due_at from tasks
             where project_id = $1 and deleted_at is null`,
          [projectId],
        )
      ).rows as TaskAnalyticsRow[];
    });
    return taskAnalytics(rows, new Date().toISOString());
  }

  async listAssignedToMe(ctx: Ctx): Promise<Task[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${COLS} from tasks
             where assignee_id = current_user_id() and deleted_at is null
             order by coalesce(due_at, 'infinity'), created_at desc`,
        )
        .then((r) => r.rows as Task[]),
    );
  }

  async get(
    ctx: Ctx,
    id: string,
  ): Promise<{ task: Task; checklist: ChecklistItem[]; comments: TaskComment[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const task = (await client.query(`select ${COLS} from tasks where id = $1`, [id]))
        .rows[0] as Task | undefined;
      if (!task) throw new NotFoundException('Task not found');
      const checklist = (
        await client.query(
          `select id, task_id, text, done from task_checklist_items
             where task_id = $1 order by created_at`,
          [id],
        )
      ).rows as ChecklistItem[];
      const comments = (
        await client.query(
          `select ${COMMENT_COLS} from task_comments
             where task_id = $1 order by created_at`,
          [id],
        )
      ).rows as TaskComment[];
      return { task, checklist, comments };
    });
  }

  /** Partial update with optimistic concurrency (expectedVersion from If-Match). */
  async update(ctx: Ctx, id: string, dto: UpdateTaskDto, expectedVersion: number): Promise<Task> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) {
      throw new BadRequestException('If-Match header with the current version is required');
    }
    const canAssign = await this.permissions.has({ orgId, userId: ctx.userId }, 'task:assign');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (await client.query(`select ${COLS} from tasks where id = $1`, [id]))
        .rows[0] as Task | undefined;
      if (!current) throw new NotFoundException('Task not found');
      if (current.version !== expectedVersion) {
        throw new ConflictException('Task was modified by someone else — refetch and retry');
      }

      if (dto.status && dto.status !== current.status) {
        const allowed = TRANSITIONS[current.status] ?? [];
        if (!allowed.includes(dto.status)) {
          throw new BadRequestException(
            `Invalid status transition: ${current.status} → ${dto.status}`,
          );
        }
      }
      if (dto.assigneeId !== undefined && dto.assigneeId !== current.assignee_id) {
        if (!canAssign) throw new ForbiddenException('task:assign is required to reassign');
        if (dto.assigneeId && !(await this.isProjectMember(client, current.project_id, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this project');
        }
      }

      const updated = (
        await client.query(
          `update tasks set
             title = coalesce($2, title),
             description = coalesce($3, description),
             priority = coalesce($4, priority),
             status = coalesce($5, status),
             assignee_id = case when $6::boolean then $7 else assignee_id end,
             due_at = coalesce($8, due_at),
             version = version + 1
           where id = $1 and version = $9
           returning ${COLS}`,
          [
            id,
            dto.title ?? null,
            dto.description ?? null,
            dto.priority ?? null,
            dto.status ?? null,
            dto.assigneeId !== undefined, // whether to touch assignee
            dto.assigneeId ?? null,
            dto.dueAt ?? null,
            expectedVersion,
          ],
        )
      ).rows[0] as Task | undefined;
      if (!updated) throw new ConflictException('Concurrent modification — refetch and retry');

      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, before, after)
           values (current_org_id(), current_user_id(), 'task.update', 'task', $1, $2, $3)`,
        [id, JSON.stringify(current), JSON.stringify(updated)],
      );
      return updated;
    });
  }

  async addChecklistItem(ctx: Ctx, taskId: string, text: string): Promise<ChecklistItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const exists = (await client.query('select 1 from tasks where id = $1', [taskId])).rows.length;
      if (!exists) throw new NotFoundException('Task not found');
      return (
        await client.query(
          `insert into task_checklist_items (org_id, task_id, text, created_by)
             values (current_org_id(), $1, $2, current_user_id())
           returning id, task_id, text, done`,
          [taskId, text],
        )
      ).rows[0] as ChecklistItem;
    });
  }

  async setChecklistItemDone(
    ctx: Ctx,
    taskId: string,
    itemId: string,
    done: boolean,
  ): Promise<ChecklistItem> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `update task_checklist_items set done = $3
             where id = $1 and task_id = $2 returning id, task_id, text, done`,
          [itemId, taskId, done],
        )
      ).rows[0] as ChecklistItem | undefined;
      if (!row) throw new NotFoundException('Checklist item not found');
      return row;
    });
  }

  async listComments(ctx: Ctx, taskId: string): Promise<TaskComment[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const exists = (await client.query('select 1 from tasks where id = $1', [taskId])).rows.length;
      if (!exists) throw new NotFoundException('Task not found');
      return (
        await client.query(
          `select ${COMMENT_COLS} from task_comments
             where task_id = $1 order by created_at`,
          [taskId],
        )
      ).rows as TaskComment[];
    });
  }

  async addComment(ctx: Ctx, taskId: string, body: string): Promise<TaskComment> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const exists = (await client.query('select 1 from tasks where id = $1', [taskId])).rows.length;
      if (!exists) throw new NotFoundException('Task not found');
      const comment = (
        await client.query(
          `insert into task_comments (org_id, task_id, body, created_by)
             values (current_org_id(), $1, $2, current_user_id())
           returning ${COMMENT_COLS}`,
          [taskId, body],
        )
      ).rows[0] as TaskComment;
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'task.comment', 'task', $1, $2)`,
        [taskId, JSON.stringify({ commentId: comment.id })],
      );
      return comment;
    });
  }

  /** Edit a comment — author only. */
  async editComment(ctx: Ctx, taskId: string, commentId: string, body: string): Promise<TaskComment> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = (
        await client.query(
          `select created_by from task_comments where id = $1 and task_id = $2`,
          [commentId, taskId],
        )
      ).rows[0] as { created_by: string | null } | undefined;
      if (!existing) throw new NotFoundException('Comment not found');
      const me = (await client.query('select current_user_id() as id')).rows[0] as { id: string };
      if (existing.created_by !== me.id) {
        throw new ForbiddenException('Only the author can edit a comment');
      }
      return (
        await client.query(
          `update task_comments set body = $3, edited_at = now()
             where id = $1 and task_id = $2 returning ${COMMENT_COLS}`,
          [commentId, taskId, body],
        )
      ).rows[0] as TaskComment;
    });
  }
}
