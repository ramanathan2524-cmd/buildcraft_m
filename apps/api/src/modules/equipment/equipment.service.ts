import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { AddEquipmentLogDto, AssignEquipmentDto, CreateEquipmentDto, UpdateEquipmentDto } from './dto/equipment.dto';
import {
  equipmentAnalytics,
  type EquipmentAnalytics,
  type EquipmentLogRow,
  type EquipmentRow,
} from './equipment.util';

export interface Equipment {
  id: string;
  code: string;
  name: string;
  category: string;
  ownership: string;
  hire_vendor_id: string | null;
  daily_rate: string;
  status: string;
  current_project_id: string | null;
  notes: string | null;
  version: number;
  created_at: string;
}

export interface EquipmentLog {
  id: string;
  equipment_id: string;
  project_id: string | null;
  log_type: string;
  log_date: string;
  hours: string;
  cost: string;
  note: string | null;
  logged_by: string | null;
  created_at: string;
}

const EQ_COLS = `id, code, name, category, ownership, hire_vendor_id, daily_rate, status,
  current_project_id, notes, version, created_at`;
const LOG_COLS = `id, equipment_id, project_id, log_type, log_date, hours, cost, note, logged_by, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class EquipmentService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async projectInOrg(client: PoolClient, projectId: string): Promise<boolean> {
    return (await client.query('select 1 from projects where id = $1', [projectId])).rows.length > 0;
  }

  async create(ctx: Ctx, dto: CreateEquipmentDto): Promise<Equipment> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (dto.hireVendorId) {
            const ok = (await client.query('select 1 from vendors where id = $1', [dto.hireVendorId])).rows.length;
            if (!ok) throw new BadRequestException('hireVendorId not found');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m from equipment`,
              )).rows[0] as { m: number }
            ).m,
          );
          const code = `EQP-${String(maxSeq + 1).padStart(3, '0')}`;
          return (
            await client.query(
              `insert into equipment (org_id, code, name, category, ownership, hire_vendor_id, daily_rate, notes, created_by)
                 values (current_org_id(), $1, $2, coalesce($3,'other'), coalesce($4,'owned'), $5, coalesce($6,0), $7, current_user_id())
               returning ${EQ_COLS}`,
              [code, dto.name, dto.category ?? null, dto.ownership ?? null, dto.hireVendorId ?? null, dto.dailyRate ?? null, dto.notes ?? null],
            )
          ).rows[0] as Equipment;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an equipment code — please retry');
  }

  async list(ctx: Ctx, filter: { status?: string; projectId?: string }): Promise<Equipment[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      if (filter.projectId) { params.push(filter.projectId); where.push(`current_project_id = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client.query(`select ${EQ_COLS} from equipment ${clause} order by code`, params).then((r) => r.rows as Equipment[]);
    });
  }

  /**
   * Fleet analytics across the org's equipment: the status mix, utilisation of
   * the ready fleet, committed day-rate of deployed plant, and a usage/
   * maintenance cost-and-hours rollup from the logs. Read-only; the maths is the
   * pure equipmentAnalytics helper. Equipment is org-level (not project-scoped).
   */
  async analytics(ctx: Ctx): Promise<EquipmentAnalytics> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const equipment = (await client.query(`select status, daily_rate from equipment`)).rows as EquipmentRow[];
      const logs = (await client.query(`select log_type, hours, cost from equipment_logs`)).rows as EquipmentLogRow[];
      return equipmentAnalytics(equipment, logs);
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ equipment: Equipment; logs: EquipmentLog[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const equipment = (await client.query(`select ${EQ_COLS} from equipment where id = $1`, [id])).rows[0] as Equipment | undefined;
      if (!equipment) return undefined;
      const logs = (await client.query(`select ${LOG_COLS} from equipment_logs where equipment_id = $1 order by log_date desc, created_at desc`, [id])).rows as EquipmentLog[];
      return { equipment, logs };
    });
    if (!res) throw new NotFoundException('Equipment not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdateEquipmentDto, expectedVersion: number): Promise<Equipment> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status, version from equipment where id = $1', [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Equipment not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Equipment changed — refetch and retry');
      if (cur.status === 'retired') throw new BadRequestException('Retired equipment cannot be edited');
      const updated = (
        await client.query(
          `update equipment set
             name = coalesce($2, name), category = coalesce($3, category),
             daily_rate = coalesce($4, daily_rate), notes = coalesce($5, notes),
             version = version + 1
           where id = $1 and version = $6 returning ${EQ_COLS}`,
          [id, dto.name ?? null, dto.category ?? null, dto.dailyRate ?? null, dto.notes ?? null, expectedVersion],
        )
      ).rows[0] as Equipment | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  /** Assign an available item to a project. */
  async assign(ctx: Ctx, id: string, dto: AssignEquipmentDto, expectedVersion: number): Promise<Equipment> {
    return this.statusChange(ctx, id, expectedVersion, {
      allowedFrom: ['available'],
      to: 'assigned',
      projectId: dto.projectId,
    });
  }

  async release(ctx: Ctx, id: string, v: number): Promise<Equipment> {
    return this.statusChange(ctx, id, v, { allowedFrom: ['assigned'], to: 'available', clearProject: true });
  }

  async toMaintenance(ctx: Ctx, id: string, v: number): Promise<Equipment> {
    return this.statusChange(ctx, id, v, { allowedFrom: ['available', 'assigned'], to: 'maintenance', clearProject: true });
  }

  async fromMaintenance(ctx: Ctx, id: string, v: number): Promise<Equipment> {
    return this.statusChange(ctx, id, v, { allowedFrom: ['maintenance'], to: 'available' });
  }

  async retire(ctx: Ctx, id: string, v: number): Promise<Equipment> {
    return this.statusChange(ctx, id, v, { allowedFrom: ['available', 'maintenance'], to: 'retired' });
  }

  private async statusChange(
    ctx: Ctx,
    id: string,
    expectedVersion: number,
    opts: { allowedFrom: string[]; to: string; projectId?: string; clearProject?: boolean },
  ): Promise<Equipment> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status, version from equipment where id = $1', [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Equipment not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Equipment changed — refetch and retry');
      if (!opts.allowedFrom.includes(cur.status)) throw new BadRequestException(`Cannot move ${cur.status} → ${opts.to}`);
      if (opts.projectId && !(await this.projectInOrg(client, opts.projectId))) {
        throw new BadRequestException('Project not found in this organization');
      }
      const newProject = opts.projectId ?? null; // set on assign; cleared when clearProject
      const keepProject = !opts.projectId && !opts.clearProject; // maintenance←available keeps nothing; retire keeps current (null anyway)
      const updated = (
        await client.query(
          `update equipment set status = $2,
             current_project_id = case when $3::boolean then current_project_id else $4 end,
             version = version + 1
           where id = $1 and version = $5 returning ${EQ_COLS}`,
          [id, opts.to, keepProject, newProject, expectedVersion],
        )
      ).rows[0] as Equipment | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'equipment', $1)`,
        [id, `equipment.${opts.to}`],
      );
      return updated;
    });
  }

  async addLog(ctx: Ctx, id: string, dto: AddEquipmentLogDto): Promise<EquipmentLog> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const eq = (await client.query('select current_project_id from equipment where id = $1', [id])).rows[0] as { current_project_id: string | null } | undefined;
      if (!eq) throw new NotFoundException('Equipment not found');
      const projectId = dto.projectId ?? eq.current_project_id;
      if (projectId && !(await this.projectInOrg(client, projectId))) throw new BadRequestException('Project not found in this organization');
      return (
        await client.query(
          `insert into equipment_logs (org_id, equipment_id, project_id, log_type, log_date, hours, cost, note, logged_by)
             values (current_org_id(), $1, $2, $3, coalesce($4::date, current_date), coalesce($5,0), coalesce($6,0), $7, current_user_id())
           returning ${LOG_COLS}`,
          [id, projectId ?? null, dto.logType, dto.logDate ?? null, dto.hours ?? null, dto.cost ?? null, dto.note ?? null],
        )
      ).rows[0] as EquipmentLog;
    });
  }
}
