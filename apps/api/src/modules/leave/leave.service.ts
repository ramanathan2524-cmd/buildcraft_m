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
  CreateHolidayDto,
  CreateLeaveRequestDto,
  CreateLeaveTypeDto,
  RejectLeaveDto,
  UpdateLeaveTypeDto,
} from './dto/leave.dto';
import {
  accruedQuota,
  canCancel,
  carryForward,
  rangesOverlap,
  requestWorkingDays,
  transitionError,
  workingDaysBetween,
  type LeaveStatus,
} from './leave.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  paid: boolean;
  annual_quota_days: string;
  accrual: 'annual' | 'monthly';
  carry_forward_cap: string;
  active: boolean;
  version: number;
}

export interface Holiday {
  id: string;
  holiday_date: string;
  name: string;
  version: number;
}

export interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  working_days: string;
  half_day: boolean;
  reason: string | null;
  status: LeaveStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  version: number;
  created_at: string;
}

const TYPE_COLS = `id, code, name, paid, annual_quota_days, accrual, carry_forward_cap, active, version`;
const HOLIDAY_COLS = `id, to_char(holiday_date, 'YYYY-MM-DD') as holiday_date, name, version`;
const REQ_COLS = `id, user_id, leave_type_id, start_date, end_date, working_days, half_day, reason,
  status, decided_by, decided_at, decision_note, version, created_at`;

@Injectable()
export class LeaveService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  // ── Leave types ─────────────────────────────────────────────────────────────

  async listTypes(ctx: Ctx): Promise<LeaveType[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${TYPE_COLS} from leave_types order by active desc, code`).then((r) => r.rows as LeaveType[]),
    );
  }

  async createType(ctx: Ctx, dto: CreateLeaveTypeDto): Promise<LeaveType> {
    const orgId = this.requireOrg(ctx);
    try {
      return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        const row = (
          await client.query(
            `insert into leave_types (org_id, code, name, paid, annual_quota_days, accrual, carry_forward_cap, created_by)
               values (current_org_id(), $1, $2, coalesce($3,true), coalesce($4,0), coalesce($5,'annual'), coalesce($6,0), current_user_id())
             returning ${TYPE_COLS}`,
            [dto.code, dto.name, dto.paid ?? null, dto.annualQuotaDays ?? null, dto.accrual ?? null, dto.carryForwardCap ?? null],
          )
        ).rows[0] as LeaveType;
        await this.audit(client, 'leave_type.create', row.id);
        return row;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('A leave type with that code already exists');
      throw e;
    }
  }

  async updateType(ctx: Ctx, id: string, dto: UpdateLeaveTypeDto): Promise<LeaveType> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `update leave_types set
             name = coalesce($2, name),
             paid = coalesce($3, paid),
             annual_quota_days = coalesce($4, annual_quota_days),
             accrual = coalesce($5, accrual),
             carry_forward_cap = coalesce($6, carry_forward_cap),
             active = coalesce($7, active),
             version = version + 1
           where id = $1 returning ${TYPE_COLS}`,
          [id, dto.name ?? null, dto.paid ?? null, dto.annualQuotaDays ?? null, dto.accrual ?? null, dto.carryForwardCap ?? null, dto.active ?? null],
        )
      ).rows[0] as LeaveType | undefined;
      if (!row) throw new NotFoundException('Leave type not found');
      await this.audit(client, 'leave_type.update', id);
      return row;
    });
  }

  // ── Public holidays ─────────────────────────────────────────────────────────

  async listHolidays(ctx: Ctx, year?: number): Promise<Holiday[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const params: unknown[] = [];
      let clause = '';
      if (year && Number.isFinite(year)) {
        params.push(year);
        clause = `where extract(year from holiday_date) = $1`;
      }
      return client
        .query(`select ${HOLIDAY_COLS} from holidays ${clause} order by holiday_date`, params)
        .then((r) => r.rows as Holiday[]);
    });
  }

  async createHoliday(ctx: Ctx, dto: CreateHolidayDto): Promise<Holiday> {
    const orgId = this.requireOrg(ctx);
    try {
      return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        const row = (
          await client.query(
            `insert into holidays (org_id, holiday_date, name, created_by)
               values (current_org_id(), $1, $2, current_user_id()) returning ${HOLIDAY_COLS}`,
            [dto.date.slice(0, 10), dto.name],
          )
        ).rows[0] as Holiday;
        await this.audit(client, 'holiday.create', row.id);
        return row;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('A holiday already exists on that date');
      throw e;
    }
  }

  async deleteHoliday(ctx: Ctx, id: string): Promise<{ id: string }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`delete from holidays where id = $1 returning id`, [id])).rows[0] as
        | { id: string }
        | undefined;
      if (!row) throw new NotFoundException('Holiday not found');
      await this.audit(client, 'holiday.delete', id);
      return row;
    });
  }

  /** Holiday dates (YYYY-MM-DD) within an inclusive range, for working-day maths. */
  private async holidaySet(client: PoolClient, startDate: string, endDate: string): Promise<Set<string>> {
    const rows = (
      await client.query(
        `select to_char(holiday_date, 'YYYY-MM-DD') as d from holidays
           where holiday_date between $1 and $2`,
        [startDate, endDate],
      )
    ).rows as { d: string }[];
    return new Set(rows.map((r) => r.d));
  }

  // ── Requests ──────────────────────────────────────────────────────────────

  async listRequests(ctx: Ctx, filter: { status?: string; userId?: string }): Promise<LeaveRequest[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      if (filter.userId) { params.push(filter.userId); where.push(`user_id = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${REQ_COLS} from leave_requests ${clause} order by start_date desc`, params)
        .then((r) => r.rows as LeaveRequest[]);
    });
  }

  async listMine(ctx: Ctx): Promise<LeaveRequest[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${REQ_COLS} from leave_requests where user_id = $1 order by start_date desc`, [ctx.userId])
        .then((r) => r.rows as LeaveRequest[]),
    );
  }

  async create(ctx: Ctx, dto: CreateLeaveRequestDto): Promise<LeaveRequest> {
    const orgId = this.requireOrg(ctx);
    const startDate = dto.startDate.slice(0, 10);
    const endDate = dto.endDate.slice(0, 10);
    const halfDay = dto.halfDay === true;
    if (halfDay && startDate !== endDate) {
      throw new BadRequestException('A half-day request must cover a single date (start and end must match)');
    }
    if (workingDaysBetween(startDate, endDate) <= 0) {
      throw new BadRequestException('The range must contain at least one working day (weekends excluded)');
    }

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const type = (await client.query(`select id, active from leave_types where id = $1`, [dto.leaveTypeId])).rows[0] as
        | { id: string; active: boolean }
        | undefined;
      if (!type) throw new BadRequestException('leaveTypeId not found in this organization');
      if (!type.active) throw new BadRequestException('That leave type is not active');

      // Exclude weekends and the org's public holidays; a half day is 0.5 of a working day.
      const days = requestWorkingDays(startDate, endDate, halfDay, await this.holidaySet(client, startDate, endDate));
      if (days <= 0) throw new BadRequestException('The range is entirely weekends and public holidays');

      // Reject a request overlapping an existing live (pending/approved) one.
      const existing = (
        await client.query(
          `select start_date, end_date from leave_requests
             where user_id = $1 and status in ('pending','approved')`,
          [ctx.userId],
        )
      ).rows as { start_date: string; end_date: string }[];
      for (const r of existing) {
        if (rangesOverlap(startDate, endDate, r.start_date.slice(0, 10), r.end_date.slice(0, 10))) {
          throw new ConflictException('This overlaps an existing pending or approved leave request');
        }
      }

      const row = (
        await client.query(
          `insert into leave_requests (org_id, user_id, leave_type_id, start_date, end_date, working_days, half_day, reason)
             values (current_org_id(), current_user_id(), $1, $2, $3, $4, $5, $6) returning ${REQ_COLS}`,
          [dto.leaveTypeId, startDate, endDate, days, halfDay, dto.reason ?? null],
        )
      ).rows[0] as LeaveRequest;
      await this.audit(client, 'leave_request.create', row.id);
      return row;
    });
  }

  private async decide(
    ctx: Ctx,
    id: string,
    to: 'approved' | 'rejected',
    expectedVersion: number,
    note: string | null,
  ): Promise<LeaveRequest> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (await client.query(`select ${REQ_COLS} from leave_requests where id = $1 for update`, [id]))
        .rows[0] as LeaveRequest | undefined;
      if (!current) throw new NotFoundException('Leave request not found');
      if (current.version !== expectedVersion) throw new ConflictException('Request changed — refetch and retry');
      const err = transitionError(current.status, to);
      if (err) throw new BadRequestException(err);
      if (current.user_id === ctx.userId) throw new ForbiddenException('You cannot decide your own leave request');

      const updated = (
        await client.query(
          `update leave_requests set status = $2, decided_by = current_user_id(), decided_at = now(),
             decision_note = $3, version = version + 1
           where id = $1 and version = $4 returning ${REQ_COLS}`,
          [id, to, note, expectedVersion],
        )
      ).rows[0] as LeaveRequest | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, `leave_request.${to}`, id);
      return updated;
    });
  }

  approve(ctx: Ctx, id: string, v: number) { return this.decide(ctx, id, 'approved', v, null); }
  reject(ctx: Ctx, id: string, v: number, dto: RejectLeaveDto) { return this.decide(ctx, id, 'rejected', v, dto.note); }

  async cancel(ctx: Ctx, id: string, expectedVersion: number): Promise<LeaveRequest> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    const today = new Date().toISOString().slice(0, 10);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (await client.query(`select ${REQ_COLS} from leave_requests where id = $1 for update`, [id]))
        .rows[0] as LeaveRequest | undefined;
      if (!current) throw new NotFoundException('Leave request not found');
      if (current.version !== expectedVersion) throw new ConflictException('Request changed — refetch and retry');
      if (current.user_id !== ctx.userId) throw new ForbiddenException('You can only cancel your own leave request');
      if (!canCancel(current.status, current.start_date.slice(0, 10), today)) {
        throw new BadRequestException('This request can no longer be cancelled');
      }
      const updated = (
        await client.query(
          `update leave_requests set status = 'cancelled', version = version + 1
             where id = $1 and version = $2 returning ${REQ_COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as LeaveRequest | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'leave_request.cancel', id);
      return updated;
    });
  }

  // ── Balance ─────────────────────────────────────────────────────────────────

  async balanceFor(
    ctx: Ctx,
    userId: string,
  ): Promise<Array<{ leave_type_id: string; code: string; name: string; quota: number; accrued: number; carried_in: number; used: number; remaining: number }>> {
    const orgId = this.requireOrg(ctx);
    const now = new Date();
    const year = now.getUTCFullYear();
    const asOf = now.toISOString().slice(0, 10);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const types = (
        await client.query(
          `select id, code, name, annual_quota_days, accrual, carry_forward_cap
             from leave_types where active and annual_quota_days > 0 order by code`,
        )
      ).rows as { id: string; code: string; name: string; annual_quota_days: string; accrual: string; carry_forward_cap: string }[];
      // Approved working days per type for this year and the previous year.
      const used = (
        await client.query(
          `select leave_type_id, extract(year from start_date)::int as yr, coalesce(sum(working_days),0) as used
             from leave_requests
            where user_id = $1 and status = 'approved' and extract(year from start_date) in ($2, $3)
            group by leave_type_id, yr`,
          [userId, year, year - 1],
        )
      ).rows as { leave_type_id: string; yr: number; used: string }[];
      const usedBy = (typeId: string, yr: number) =>
        Number(used.find((u) => u.leave_type_id === typeId && u.yr === yr)?.used ?? 0);

      return types.map((t) => {
        const annual = Number(t.annual_quota_days);
        const accrued = accruedQuota(annual, t.accrual, asOf);
        const carriedIn = carryForward(annual, usedBy(t.id, year - 1), Number(t.carry_forward_cap));
        const usedThisYear = usedBy(t.id, year);
        const remaining = Math.round((accrued + carriedIn - usedThisYear) * 10) / 10;
        return { leave_type_id: t.id, code: t.code, name: t.name, quota: annual, accrued, carried_in: carriedIn, used: usedThisYear, remaining };
      });
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'leave', $2)`,
      [action, resourceId],
    );
  }
}
