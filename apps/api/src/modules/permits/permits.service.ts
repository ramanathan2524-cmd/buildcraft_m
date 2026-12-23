import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { findCity } from '../building/cities';
import { checkPlan, type PlanInput } from '../building/plan-rules.util';
import type { CreatePermitDto, SavePermitDto, StartPermitsDto } from './dto/permits.dto';
import { defaultExpiry, permitAlert, permitList, type PermitAlert, type PermitStage, type PermitStatus } from './permits.util';

interface Ctx { orgId: string | null; userId: string }
export interface Permit {
  id: string;
  project_id: string;
  key: string | null;
  stage: PermitStage;
  title: string;
  authority: string;
  why: string;
  certain: boolean;
  status: PermitStatus;
  documents: { name: string; done: boolean }[];
  reference_no: string | null;
  due_on: string | null;
  applied_on: string | null;
  granted_on: string | null;
  expires_on: string | null;
  fee: number | null;
  note: string | null;
  version: number;
  updated_at: string;
  alert: PermitAlert;
  days: number | null;
}

const day = (c: string): string => `to_char(${c}, 'YYYY-MM-DD') as ${c}`;
const COLS = `id, project_id, key, stage, title, authority, why, certain, status, documents, reference_no,
  ${['due_on', 'applied_on', 'granted_on', 'expires_on'].map(day).join(', ')}, fee::float8 as fee, note, version, updated_at`;

@Injectable()
export class PermitsService {
  constructor(private readonly db: DbService) {}

  private tenant(ctx: Ctx): { orgId: string; userId: string } {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return { orgId: ctx.orgId, userId: ctx.userId };
  }

  private async requireMember(client: PoolClient, projectId: string): Promise<void> {
    const member = await client.query(
      `select 1 from project_members where project_id = $1 and user_id = current_user_id() and status = 'active' limit 1`, [projectId]);
    if (!member.rows.length) throw new ForbiddenException('Not a member of this project');
  }

  private audit(client: PoolClient, action: string, id: string | null, after: unknown = null) {
    return client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after) values (current_org_id(), current_user_id(), $1, 'permit', $2, $3)`,
      [action, id, after === null ? null : JSON.stringify(after)]);
  }

  private async all(client: PoolClient, projectId: string): Promise<Permit[]> {
    const rows = (await client.query(
      `select ${COLS} from permits where project_id = $1
        order by array_position(array['before','during','finish'], stage), position, created_at`, [projectId])).rows as Permit[];
    const today = new Date().toISOString().slice(0, 10);
    const complete = rows.some((r) => r.key === 'completion' && r.status === 'granted');
    return rows.map((r) => ({ ...r, ...permitAlert(r, today, complete) }));
  }

  async list(ctx: Ctx, projectId: string): Promise<Permit[]> {
    return this.db.withTenant(this.tenant(ctx), (client) => this.all(client, projectId));
  }

  /** Adds the approvals this project needs. Rows already there are left alone, so it is safe to repeat. */
  async start(ctx: Ctx, dto: StartPermitsDto): Promise<Permit[]> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      await this.requireMember(client, dto.projectId);
      let plan: Parameters<typeof permitList>[0] = null;
      if (dto.planId) {
        const row = (await client.query(`select input from building_plans where id = $1 and project_id = $2`, [dto.planId, dto.projectId])).rows[0] as { input: PlanInput } | undefined;
        if (!row) throw new NotFoundException('Plan not found in this project');
        plan = { input: row.input, rules: checkPlan(row.input, findCity(row.input.city)!) };
      }
      let position = 0;
      let added = 0;
      for (const p of permitList(plan)) {
        position += 1;
        const res = await client.query(
          `insert into permits (org_id, project_id, key, stage, position, title, authority, why, certain, documents, created_by)
             values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, current_user_id())
           on conflict (project_id, key) do nothing`,
          [dto.projectId, p.key, p.stage, position, p.title, p.authority, p.why, p.certain, JSON.stringify(p.documents.map((name) => ({ name, done: false })))]);
        added += res.rowCount ?? 0;
      }
      if (added) await this.audit(client, 'permit.list_started', null, { projectId: dto.projectId, planId: dto.planId ?? null, added });
      return this.all(client, dto.projectId);
    });
  }

  async create(ctx: Ctx, dto: CreatePermitDto): Promise<Permit[]> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      await this.requireMember(client, dto.projectId);
      const { id } = (await client.query(
        `insert into permits (org_id, project_id, stage, title, authority, created_by)
           values (current_org_id(), $1, $2, $3, $4, current_user_id()) returning id`,
        [dto.projectId, dto.stage, dto.title, dto.authority ?? ''])).rows[0] as { id: string };
      await this.audit(client, 'permit.created', id, { title: dto.title });
      return this.all(client, dto.projectId);
    });
  }

  private async one(client: PoolClient, id: string): Promise<Permit> {
    const row = (await client.query(`select ${COLS} from permits where id = $1`, [id])).rows[0] as Permit | undefined;
    if (!row) throw new NotFoundException('Permit not found');
    return row;
  }

  async save(ctx: Ctx, id: string, dto: SavePermitDto, expectedVersion: number): Promise<Permit[]> {
    if (!Number.isInteger(expectedVersion)) throw new BadRequestException('If-Match version is required');
    const days = [dto.dueOn, dto.appliedOn, dto.grantedOn, dto.expiresOn].filter((d): d is string => !!d);
    for (const d of days) {
      if (new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) throw new BadRequestException(`${d} is not a real date`);
    }
    if (dto.status === 'granted' && !dto.grantedOn) throw new BadRequestException('Enter the date it was granted.');
    if (dto.appliedOn && dto.grantedOn && dto.grantedOn < dto.appliedOn) throw new BadRequestException('The granted date is before the applied date.');
    if (dto.grantedOn && dto.expiresOn && dto.expiresOn < dto.grantedOn) throw new BadRequestException('The end date is before the granted date.');
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const permit = await this.one(client, id);
      await this.requireMember(client, permit.project_id);
      // The five years only fill in when it is first granted, so a cleared or corrected date stays as typed.
      const expires = dto.expiresOn ?? (dto.status === 'granted' && permit.status !== 'granted' ? defaultExpiry(permit.key, dto.grantedOn!) : null);
      const updated = await client.query(
        `update permits set status = $2, documents = $3, reference_no = $4, due_on = $5, applied_on = $6, granted_on = $7, expires_on = $8,
                fee = $9, note = $10, version = version + 1
          where id = $1 and version = $11`,
        [id, dto.status, JSON.stringify(dto.documents.map(({ name, done }) => ({ name, done }))), dto.referenceNo || null, dto.dueOn ?? null, dto.appliedOn ?? null,
          dto.grantedOn ?? null, expires, dto.fee ?? null, dto.note || null, expectedVersion]);
      if (!updated.rowCount) throw new ConflictException('Someone else changed this. Reload the page and try again.');
      if (dto.status !== permit.status) await this.audit(client, 'permit.status_changed', id, { from: permit.status, to: dto.status });
      return this.all(client, permit.project_id);
    });
  }

  async remove(ctx: Ctx, id: string): Promise<Permit[]> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const permit = await this.one(client, id);
      await this.requireMember(client, permit.project_id);
      await client.query(`delete from permits where id = $1`, [id]);
      await this.audit(client, 'permit.deleted', id, { title: permit.title });
      return this.all(client, permit.project_id);
    });
  }
}
