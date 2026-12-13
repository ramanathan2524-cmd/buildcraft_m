import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ActDto, CreateApprovalRequestDto, CreateWorkflowDto } from './dto/approvals.dto';
import { approvalAnalytics, type ApprovalAnalytics } from './approvals.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}
export interface Step {
  id: string;
  step_index: number;
  approver_type: 'role' | 'user';
  approver_ref: string;
  state: string;
}
export interface Request {
  id: string;
  workflow_key: string;
  resource_type: string;
  resource_id: string;
  state: string;
  amount: string | null;
  created_by: string | null;
  version: number;
}

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly db: DbService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async actorRoleKeys(client: PoolClient): Promise<string[]> {
    const rows = (
      await client.query(
        `select r.key from memberships m
           join membership_roles mr on mr.membership_id = m.id
           join roles r on r.id = mr.role_id
          where m.user_id = current_user_id() and m.org_id = current_org_id() and m.status = 'active'`,
      )
    ).rows as { key: string }[];
    return rows.map((r) => r.key);
  }

  private isApprover(step: Step, userId: string, roleKeys: string[]): boolean {
    return step.approver_type === 'user'
      ? step.approver_ref === userId
      : roleKeys.includes(step.approver_ref);
  }

  // --- Workflow definitions ------------------------------------------------
  async createWorkflow(ctx: Ctx, dto: CreateWorkflowDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `insert into workflows (org_id, key, definition)
             values (current_org_id(), $1, $2)
           on conflict (org_id, key) do update set definition = excluded.definition
           returning id, key, definition`,
          [dto.key, JSON.stringify({ steps: dto.steps })],
        )
        .then((r) => r.rows[0]),
    );
  }

  async listWorkflows(ctx: Ctx) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select id, key, definition from workflows order by key`).then((r) => r.rows),
    );
  }

  /** Org-wide approval-queue rollup: state mix, pending value and per-workflow backlog. */
  async analytics(ctx: Ctx): Promise<ApprovalAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select state, amount, workflow_key from approval_requests`)
        .then((r) => r.rows as { state: string; amount: string | null; workflow_key: string }[]),
    );
    return approvalAnalytics(rows);
  }

  // --- Requests ------------------------------------------------------------
  async createRequest(ctx: Ctx, dto: CreateApprovalRequestDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const wf = (await client.query(`select definition from workflows where key = $1`, [dto.workflowKey]))
        .rows[0] as { definition: { steps: { approverType: 'role' | 'user'; approverRef: string; minAmount?: number }[] } } | undefined;
      if (!wf) throw new BadRequestException('Workflow not found');

      const amount = dto.amount ?? null;
      const included = wf.definition.steps.filter(
        (s) => s.minAmount == null || (amount != null && amount >= s.minAmount),
      );

      const req = (
        await client.query(
          `insert into approval_requests (org_id, workflow_key, resource_type, resource_id, amount, created_by, state)
             values (current_org_id(), $1, $2, $3, $4, current_user_id(), $5)
           returning id, workflow_key, resource_type, resource_id, state, amount, created_by, version`,
          [dto.workflowKey, dto.resourceType, dto.resourceId, amount, included.length ? 'pending' : 'approved'],
        )
      ).rows[0] as Request;

      for (let i = 0; i < included.length; i++) {
        await client.query(
          `insert into approval_steps (request_id, step_index, approver_type, approver_ref, state)
             values ($1, $2, $3, $4, 'pending')`,
          [req.id, i, included[i].approverType, included[i].approverRef],
        );
      }
      await client.query(
        `insert into approval_events (request_id, from_state, to_state, actor_id)
           values ($1, null, $2, current_user_id())`,
        [req.id, req.state],
      );
      // Notify the first step's approver(s) in the same transaction.
      if (req.state === 'pending' && included.length) {
        await this.notifications.emitToApprover(
          client,
          { approver_type: included[0].approverType, approver_ref: included[0].approverRef },
          'approval.requested',
          { requestId: req.id, resourceType: req.resource_type, amount: req.amount },
          ctx.userId,
        );
      }
      return this.loadDetail(client, req.id);
    });
  }

  private async loadDetail(client: PoolClient, id: string) {
    const req = (
      await client.query(
        `select id, workflow_key, resource_type, resource_id, state, amount, created_by, version
           from approval_requests where id = $1`,
        [id],
      )
    ).rows[0] as Request | undefined;
    if (!req) throw new NotFoundException('Approval request not found');
    const steps = (
      await client.query(
        `select id, step_index, approver_type, approver_ref, state, acted_by, acted_at, comment
           from approval_steps where request_id = $1 order by step_index`,
        [id],
      )
    ).rows;
    return { request: req, steps };
  }

  async get(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => this.loadDetail(client, id));
  }

  /** Requests awaiting the caller's action (current step approver, not the maker). */
  async inbox(ctx: Ctx) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const roleKeys = await this.actorRoleKeys(client);
      const pending = (
        await client.query(
          `select id, workflow_key, resource_type, resource_id, state, amount, created_by, version
             from approval_requests where state = 'pending' order by created_at`,
        )
      ).rows as Request[];

      const out: { request: Request; currentStep: Step }[] = [];
      for (const req of pending) {
        if (req.created_by === ctx.userId) continue; // maker-checker
        const steps = (
          await client.query(
            `select id, step_index, approver_type, approver_ref, state from approval_steps
               where request_id = $1 order by step_index`,
            [req.id],
          )
        ).rows as Step[];
        const current = steps.find((s) => s.state === 'pending');
        if (current && this.isApprover(current, ctx.userId, roleKeys)) {
          out.push({ request: req, currentStep: current });
        }
      }
      return out;
    });
  }

  /** Approve / reject / request revision on the current step. */
  async act(ctx: Ctx, id: string, dto: ActDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const req = (
        await client.query(
          `select id, state, created_by, version from approval_requests where id = $1 for update`,
          [id],
        )
      ).rows[0] as Request | undefined;
      if (!req) throw new NotFoundException('Approval request not found');
      if (req.state !== 'pending') throw new ConflictException(`Request is ${req.state}; no action possible`);

      // No self-approval / maker-checker.
      if (req.created_by === ctx.userId) {
        throw new ForbiddenException('The requester cannot act on their own approval (maker-checker)');
      }

      const steps = (
        await client.query(
          `select id, step_index, approver_type, approver_ref, state from approval_steps
             where request_id = $1 order by step_index`,
          [id],
        )
      ).rows as Step[];
      const current = steps.find((s) => s.state === 'pending');
      if (!current) throw new ConflictException('No pending step');

      const roleKeys = await this.actorRoleKeys(client);
      if (!this.isApprover(current, ctx.userId, roleKeys)) {
        throw new ForbiddenException('You are not the approver for the current step');
      }

      let fromState = 'pending';
      let toState = 'pending';
      if (dto.action === 'reject') {
        await client.query(
          `update approval_steps set state = 'rejected', acted_by = current_user_id(), acted_at = now(), comment = $2 where id = $1`,
          [current.id, dto.comment ?? null],
        );
        toState = 'rejected';
      } else if (dto.action === 'revise') {
        toState = 'revision';
      } else {
        // approve current step
        await client.query(
          `update approval_steps set state = 'approved', acted_by = current_user_id(), acted_at = now(), comment = $2 where id = $1`,
          [current.id, dto.comment ?? null],
        );
        const remaining = steps.filter((s) => s.id !== current.id && s.state === 'pending').length;
        toState = remaining > 0 ? 'pending' : 'approved';
      }

      if (toState !== 'pending') {
        await client.query(
          `update approval_requests set state = $2, version = version + 1 where id = $1`,
          [id, toState],
        );
      }
      await client.query(
        `insert into approval_events (request_id, from_state, to_state, actor_id) values ($1, $2, $3, current_user_id())`,
        [id, fromState, toState],
      );

      // Notify in the same transaction: next approver if advanced, else the requester.
      if (toState === 'pending') {
        const next = steps
          .filter((s) => s.id !== current.id && s.state === 'pending')
          .sort((a, b) => a.step_index - b.step_index)[0];
        if (next) {
          await this.notifications.emitToApprover(
            client, next, 'approval.pending',
            { requestId: id, resourceType: req.resource_type }, ctx.userId,
          );
        }
      } else if (req.created_by && req.created_by !== ctx.userId) {
        await this.notifications.emit(client, req.created_by, `approval.${toState}`, {
          requestId: id, resourceType: req.resource_type,
        });
      }
      return this.loadDetail(client, id);
    });
  }
}
