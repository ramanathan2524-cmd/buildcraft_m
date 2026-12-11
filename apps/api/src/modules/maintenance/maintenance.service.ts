import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import {
  CompleteWorkOrderDto,
  CreateScheduleDto,
  CreateWorkOrderDto,
  UpdateScheduleDto,
} from './dto/maintenance.dto';
import { maintenanceCompliance, type MaintenanceCompliance, type WorkOrderRow } from './maintenance.util';

export interface MaintenanceSchedule {
  id: string;
  asset_id: string;
  code: string;
  title: string;
  instructions: string | null;
  frequency_days: number;
  next_due: string;
  status: string;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface WorkOrder {
  id: string;
  schedule_id: string | null;
  asset_id: string;
  code: string;
  title: string;
  due_date: string;
  status: string;
  notes: string | null;
  completed_at: string | null;
  completed_by: string | null;
  verified_at: string | null;
  verified_by: string | null;
  version: number;
  created_at: string;
}

const S_COLS = `id, asset_id, code, title, instructions, frequency_days, next_due, status,
  created_by, version, created_at`;
const W_COLS = `id, schedule_id, asset_id, code, title, due_date, status, notes,
  completed_at, completed_by, verified_at, verified_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class MaintenanceService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async nextCode(client: PoolClient, table: string): Promise<number> {
    const m = (
      await client.query(
        `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m from ${table}`,
      )
    ).rows[0] as { m: number };
    return Number(m.m) + 1;
  }

  // ---- Schedules ---------------------------------------------------------

  async createSchedule(ctx: Ctx, dto: CreateScheduleDto): Promise<MaintenanceSchedule> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const asset = (
            await client.query(`select status from assets where id = $1`, [dto.assetId])
          ).rows[0] as { status: string } | undefined;
          if (!asset) throw new BadRequestException('Asset not found in this organization');
          if (asset.status !== 'active') {
            throw new BadRequestException('Cannot schedule maintenance on a decommissioned asset');
          }
          const code = `PPM-${String(await this.nextCode(client, 'maintenance_schedules')).padStart(3, '0')}`;
          const row = (
            await client.query(
              `insert into maintenance_schedules
                 (org_id, asset_id, code, title, instructions, frequency_days, next_due, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6::date, current_user_id())
               returning ${S_COLS}`,
              [dto.assetId, code, dto.title, dto.instructions ?? null, dto.frequencyDays, dto.firstDue],
            )
          ).rows[0] as MaintenanceSchedule;
          await this.audit(client, 'maintenance.schedule.create', 'maintenance_schedule', row.id);
          return row;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a schedule code — please retry');
  }

  async listSchedules(
    ctx: Ctx,
    filter: { assetId?: string; status?: string },
  ): Promise<MaintenanceSchedule[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.assetId) { params.push(filter.assetId); where.push(`asset_id = $${params.length}`); }
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${S_COLS} from maintenance_schedules ${clause} order by next_due, code`, params)
        .then((r) => r.rows as MaintenanceSchedule[]);
    });
  }

  async getSchedule(
    ctx: Ctx,
    id: string,
  ): Promise<{ schedule: MaintenanceSchedule; workOrders: WorkOrder[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const schedule = (
        await client.query(`select ${S_COLS} from maintenance_schedules where id = $1`, [id])
      ).rows[0] as MaintenanceSchedule | undefined;
      if (!schedule) return undefined;
      const workOrders = (
        await client.query(
          `select ${W_COLS} from maintenance_work_orders where schedule_id = $1 order by due_date desc`,
          [id],
        )
      ).rows as WorkOrder[];
      return { schedule, workOrders };
    });
    if (!res) throw new NotFoundException('Schedule not found');
    return res;
  }

  async updateSchedule(
    ctx: Ctx,
    id: string,
    dto: UpdateScheduleDto,
    expectedVersion: number,
  ): Promise<MaintenanceSchedule> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select version from maintenance_schedules where id = $1', [id])
      ).rows[0] as { version: number } | undefined;
      if (!cur) throw new NotFoundException('Schedule not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Schedule changed — refetch and retry');
      const updated = (
        await client.query(
          `update maintenance_schedules set
             title = coalesce($2, title),
             instructions = coalesce($3, instructions),
             frequency_days = coalesce($4, frequency_days),
             next_due = coalesce($5::date, next_due),
             version = version + 1
           where id = $1 and version = $6 returning ${S_COLS}`,
          [id, dto.title ?? null, dto.instructions ?? null, dto.frequencyDays ?? null, dto.nextDue ?? null, expectedVersion],
        )
      ).rows[0] as MaintenanceSchedule | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'maintenance.schedule.update', 'maintenance_schedule', id);
      return updated;
    });
  }

  async setScheduleStatus(
    ctx: Ctx,
    id: string,
    status: 'active' | 'paused',
    expectedVersion: number,
  ): Promise<MaintenanceSchedule> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const updated = (
        await client.query(
          `update maintenance_schedules set status = $2, version = version + 1
             where id = $1 and version = $3 returning ${S_COLS}`,
          [id, status, expectedVersion],
        )
      ).rows[0] as MaintenanceSchedule | undefined;
      if (!updated) {
        const exists = (await client.query('select 1 from maintenance_schedules where id = $1', [id])).rows.length;
        if (!exists) throw new NotFoundException('Schedule not found');
        throw new ConflictException('Schedule changed — refetch and retry');
      }
      await this.audit(client, `maintenance.schedule.${status === 'paused' ? 'pause' : 'resume'}`, 'maintenance_schedule', id);
      return updated;
    });
  }

  // ---- Generation (PPM run) ---------------------------------------------

  /**
   * Materialise a work order for every ACTIVE schedule whose next_due has come
   * due (<= today), then advance that schedule's next_due by one period. Idempotent
   * for a given day thanks to the unique (schedule_id, due_date) constraint:
   * re-running does not duplicate an occurrence that was already generated.
   * Runs in one transaction — successive code lookups see earlier inserts.
   */
  async run(ctx: Ctx): Promise<{ created: WorkOrder[] }> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const due = (
            await client.query(
              `select ${S_COLS} from maintenance_schedules
                 where status = 'active' and next_due <= current_date
                 order by next_due, code`,
            )
          ).rows as MaintenanceSchedule[];
          const created: WorkOrder[] = [];
          for (const s of due) {
            const code = `WO-${String(await this.nextCode(client, 'maintenance_work_orders')).padStart(3, '0')}`;
            const wo = (
              await client.query(
                `insert into maintenance_work_orders
                   (org_id, schedule_id, asset_id, code, title, due_date)
                 values (current_org_id(), $1, $2, $3, $4, $5::date)
                 on conflict (schedule_id, due_date) do nothing
                 returning ${W_COLS}`,
                [s.id, s.asset_id, code, s.title, s.next_due],
              )
            ).rows[0] as WorkOrder | undefined;
            // Advance the schedule regardless, so a skipped-because-duplicate
            // occurrence still moves the window forward.
            await client.query(
              `update maintenance_schedules
                 set next_due = next_due + (frequency_days * interval '1 day'), version = version + 1
                 where id = $1`,
              [s.id],
            );
            if (wo) {
              await this.audit(client, 'maintenance.workorder.generate', 'maintenance_work_order', wo.id);
              created.push(wo);
            }
          }
          return { created };
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not generate work orders — please retry');
  }

  // ---- Work orders -------------------------------------------------------

  async createWorkOrder(ctx: Ctx, dto: CreateWorkOrderDto): Promise<WorkOrder> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const asset = (
            await client.query(`select status from assets where id = $1`, [dto.assetId])
          ).rows[0] as { status: string } | undefined;
          if (!asset) throw new BadRequestException('Asset not found in this organization');
          if (asset.status !== 'active') {
            throw new BadRequestException('Cannot raise a work order against a decommissioned asset');
          }
          const code = `WO-${String(await this.nextCode(client, 'maintenance_work_orders')).padStart(3, '0')}`;
          const wo = (
            await client.query(
              `insert into maintenance_work_orders (org_id, asset_id, code, title, due_date)
               values (current_org_id(), $1, $2, $3, $4::date) returning ${W_COLS}`,
              [dto.assetId, code, dto.title, dto.dueDate],
            )
          ).rows[0] as WorkOrder;
          await this.audit(client, 'maintenance.workorder.create', 'maintenance_work_order', wo.id);
          return wo;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a work-order code — please retry');
  }

  /**
   * PPM compliance across the maintenance work orders (optionally one asset):
   * open / done / overdue counts, a completion rate and an on-time rate.
   */
  async compliance(ctx: Ctx, assetId?: string): Promise<MaintenanceCompliance> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select status, to_char(due_date, 'YYYY-MM-DD') as due_date,
                  to_char(completed_at at time zone 'UTC', 'YYYY-MM-DD') as completed_at
             from maintenance_work_orders
            ${assetId ? 'where asset_id = $1' : ''}`,
          assetId ? [assetId] : [],
        )
        .then((r) => r.rows as WorkOrderRow[]),
    );
    return maintenanceCompliance(rows, new Date().toISOString());
  }

  async listWorkOrders(
    ctx: Ctx,
    filter: { assetId?: string; status?: string; scheduleId?: string },
  ): Promise<WorkOrder[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.assetId) { params.push(filter.assetId); where.push(`asset_id = $${params.length}`); }
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      if (filter.scheduleId) { params.push(filter.scheduleId); where.push(`schedule_id = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${W_COLS} from maintenance_work_orders ${clause} order by due_date, code`, params)
        .then((r) => r.rows as WorkOrder[]);
    });
  }

  async completeWorkOrder(
    ctx: Ctx,
    id: string,
    dto: CompleteWorkOrderDto,
    v: number,
  ): Promise<WorkOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select status, version from maintenance_work_orders where id = $1', [id])
      ).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Work order not found');
      if (cur.version !== v) throw new ConflictException('Work order changed — refetch and retry');
      if (cur.status !== 'open') throw new BadRequestException(`Cannot complete a ${cur.status} work order`);
      const updated = (
        await client.query(
          `update maintenance_work_orders set
             status = 'completed', notes = $2, completed_at = now(), completed_by = current_user_id(),
             version = version + 1
           where id = $1 and version = $3 returning ${W_COLS}`,
          [id, dto.notes, v],
        )
      ).rows[0] as WorkOrder | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'maintenance.workorder.complete', 'maintenance_work_order', id);
      return updated;
    });
  }

  async verifyWorkOrder(ctx: Ctx, id: string, v: number): Promise<WorkOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select status, version, completed_by from maintenance_work_orders where id = $1', [id])
      ).rows[0] as { status: string; version: number; completed_by: string | null } | undefined;
      if (!cur) throw new NotFoundException('Work order not found');
      if (cur.version !== v) throw new ConflictException('Work order changed — refetch and retry');
      if (cur.status !== 'completed') throw new BadRequestException(`Cannot verify a ${cur.status} work order`);
      if (cur.completed_by && cur.completed_by === ctx.userId) {
        throw new ForbiddenException('The person who completed the work cannot also verify it (maker-checker)');
      }
      const updated = (
        await client.query(
          `update maintenance_work_orders set
             status = 'verified', verified_at = now(), verified_by = current_user_id(), version = version + 1
           where id = $1 and version = $2 returning ${W_COLS}`,
          [id, v],
        )
      ).rows[0] as WorkOrder | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'maintenance.workorder.verify', 'maintenance_work_order', id);
      return updated;
    });
  }

  async cancelWorkOrder(ctx: Ctx, id: string, v: number): Promise<WorkOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select status, version from maintenance_work_orders where id = $1', [id])
      ).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Work order not found');
      if (cur.version !== v) throw new ConflictException('Work order changed — refetch and retry');
      if (cur.status !== 'open') throw new BadRequestException(`Cannot cancel a ${cur.status} work order`);
      const updated = (
        await client.query(
          `update maintenance_work_orders set status = 'cancelled', version = version + 1
             where id = $1 and version = $2 returning ${W_COLS}`,
          [id, v],
        )
      ).rows[0] as WorkOrder;
      await this.audit(client, 'maintenance.workorder.cancel', 'maintenance_work_order', id);
      return updated;
    });
  }

  private async audit(
    client: PoolClient,
    action: string,
    resourceType: string,
    resourceId: string,
  ): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, $2, $3)`,
      [action, resourceType, resourceId],
    );
  }
}
