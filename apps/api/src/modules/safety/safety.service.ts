import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { ReportIncidentDto } from './dto/report-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { CreateEmergencyContactDto } from './dto/emergency-contact.dto';
import { safetyAnalytics, type SafetyAnalytics, type SafetyAnalyticsRow } from './safety.util';

export interface SafetyIncident {
  id: string;
  project_id: string;
  reported_by: string | null;
  assignee_id: string | null;
  type: string;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  media_asset_id: string | null;
  corrective_action: string | null;
  closed_by: string | null;
  version: number;
  created_at: string;
}

export interface EmergencyContact {
  id: string;
  project_id: string | null;
  name: string;
  role: string | null;
  phone: string;
}

const COLS = `id, project_id, reported_by, assignee_id, type, title, description, severity,
  status, media_asset_id, corrective_action, closed_by, version, created_at`;

const TRANSITIONS: Record<string, string[]> = {
  reported: ['investigating', 'closed'],
  investigating: ['actioned', 'reported'],
  actioned: ['closed', 'investigating'],
  closed: ['investigating'],
};

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class SafetyService {
  constructor(private readonly db: DbService) {}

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

  /** Report an incident / near-miss / hazard. Any site member may report (§15.8). */
  async report(ctx: Ctx, dto: ReportIncidentDto, idempotencyKey?: string): Promise<SafetyIncident> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (idempotencyKey) {
        const prior = (
          await client.query(
            `select detail from sync_operations where user_id = current_user_id() and client_op_id = $1`,
            [idempotencyKey],
          )
        ).rows[0] as { detail: { incidentId: string } } | undefined;
        if (prior?.detail?.incidentId) {
          const existing = (await client.query(`select ${COLS} from safety_incidents where id = $1`, [prior.detail.incidentId]))
            .rows[0] as SafetyIncident | undefined;
          if (existing) return existing;
        }
      }
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      if (dto.mediaAssetId) {
        const ok = (
          await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, dto.projectId])
        ).rows.length;
        if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
      }

      const row = (
        await client.query(
          `insert into safety_incidents
             (org_id, project_id, reported_by, type, title, description, severity, media_asset_id, geo)
           values (current_org_id(), $1, current_user_id(), coalesce($2,'incident'), $3, $4,
             coalesce($5,'medium'), $6,
             case when $7::float8 is null or $8::float8 is null then null
                  else ST_SetSRID(ST_MakePoint($7::float8,$8::float8),4326)::geography end)
           returning ${COLS}`,
          [dto.projectId, dto.type ?? null, dto.title, dto.description ?? null, dto.severity ?? null,
           dto.mediaAssetId ?? null, dto.lng ?? null, dto.lat ?? null],
        )
      ).rows[0] as SafetyIncident;

      if (idempotencyKey) {
        await client.query(
          `insert into sync_operations (org_id, user_id, client_op_id, resource_type, status, detail)
             values (current_org_id(), current_user_id(), $1, 'safety', 'applied', $2)
           on conflict (user_id, client_op_id) do nothing`,
          [idempotencyKey, JSON.stringify({ incidentId: row.id })],
        );
      }
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'safety.report', 'safety_incident', $1, $2)`,
        [row.id, JSON.stringify(row)],
      );
      return row;
    });
  }

  async list(ctx: Ctx, projectId: string): Promise<SafetyIncident[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${COLS} from safety_incidents where project_id = $1 order by created_at desc`, [projectId])
        .then((r) => r.rows as SafetyIncident[]),
    );
  }

  /** Site-safety analytics for one project: status/type/severity mix + indicators. */
  async analytics(ctx: Ctx, projectId: string): Promise<SafetyAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select type, severity, status from safety_incidents where project_id = $1`, [projectId])
        .then((r) => r.rows as SafetyAnalyticsRow[]),
    );
    return safetyAnalytics(rows);
  }

  async get(ctx: Ctx, id: string): Promise<SafetyIncident> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from safety_incidents where id = $1`, [id]).then((x) => x.rows[0] as SafetyIncident | undefined),
    );
    if (!r) throw new NotFoundException('Safety incident not found');
    return r;
  }

  /** Investigate / action / close. Requires safety:manage (enforced by guard). */
  async update(ctx: Ctx, id: string, dto: UpdateIncidentDto, expectedVersion: number): Promise<SafetyIncident> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) {
      throw new BadRequestException('If-Match header with the current version is required');
    }
    const current = await this.get(ctx, id);
    if (current.version !== expectedVersion) {
      throw new ConflictException('Incident was modified by someone else — refetch and retry');
    }
    const target = dto.status && dto.status !== current.status ? dto.status : null;
    if (target) {
      const allowed = TRANSITIONS[current.status] ?? [];
      if (!allowed.includes(target)) {
        throw new BadRequestException(`Invalid status transition: ${current.status} → ${target}`);
      }
      if (target === 'closed') {
        const corrective = dto.correctiveAction ?? current.corrective_action;
        if (!corrective) throw new BadRequestException('A corrective action is required to close');
      }
    }

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (dto.assigneeId && dto.assigneeId !== current.assignee_id) {
        if (!(await this.isProjectMember(client, current.project_id, dto.assigneeId))) {
          throw new BadRequestException('Assignee is not a member of this project');
        }
      }
      const updated = (
        await client.query(
          `update safety_incidents set
             status = coalesce($2, status),
             severity = coalesce($3, severity),
             assignee_id = case when $4::boolean then $5 else assignee_id end,
             corrective_action = coalesce($6, corrective_action),
             closed_by = case when $2 = 'closed' then current_user_id() else closed_by end,
             closed_at = case when $2 = 'closed' then now() else closed_at end,
             version = version + 1
           where id = $1 and version = $7
           returning ${COLS}`,
          [id, target, dto.severity ?? null, dto.assigneeId !== undefined, dto.assigneeId ?? null,
           dto.correctiveAction ?? null, expectedVersion],
        )
      ).rows[0] as SafetyIncident | undefined;
      if (!updated) throw new ConflictException('Concurrent modification — refetch and retry');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, before, after)
           values (current_org_id(), current_user_id(), 'safety.update', 'safety_incident', $1, $2, $3)`,
        [id, JSON.stringify(current), JSON.stringify(updated)],
      );
      return updated;
    });
  }

  /** Emergency contacts — readable by any active member (safety-critical). */
  async listEmergencyContacts(ctx: Ctx, projectId?: string): Promise<EmergencyContact[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select id, project_id, name, role, phone from emergency_contacts
             where project_id is null ${projectId ? 'or project_id = $1' : ''}
             order by name`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as EmergencyContact[]),
    );
  }

  async addEmergencyContact(ctx: Ctx, dto: CreateEmergencyContactDto): Promise<EmergencyContact> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `insert into emergency_contacts (org_id, project_id, name, role, phone, created_by)
             values (current_org_id(), $1, $2, $3, $4, current_user_id())
           returning id, project_id, name, role, phone`,
          [dto.projectId ?? null, dto.name, dto.role ?? null, dto.phone],
        )
        .then((r) => r.rows[0] as EmergencyContact),
    );
  }
}
