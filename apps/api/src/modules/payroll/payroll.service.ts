import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreatePayrollRunDto, UpsertWageRateDto } from './dto/payroll.dto';
import {
  aggregateDailyHours,
  computeLine,
  leavePay,
  round2,
  round4,
  toCsv,
  type AttendanceRecord,
} from './payroll.util';
import { workingDaysBetween } from '../leave/leave.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface WageRate {
  id: string;
  user_id: string;
  hourly_rate: string;
  overtime_multiplier: string;
  standard_daily_hours: string;
  currency: string;
  version: number;
}

export interface PayrollRun {
  id: string;
  code: string;
  period_start: string;
  period_end: string;
  status: 'draft' | 'approved';
  total_regular_hours: string;
  total_overtime_hours: string;
  total_leave_days: string;
  total_gross: string;
  worker_count: number;
  approved_by: string | null;
  approved_at: string | null;
  version: number;
  created_at: string;
}

export interface PayrollLine {
  id: string;
  user_id: string;
  regular_hours: string;
  overtime_hours: string;
  days_worked: number;
  leave_days: string;
  leave_pay: string;
  hourly_rate: string;
  overtime_multiplier: string;
  standard_daily_hours: string;
  gross_pay: string;
  has_rate: boolean;
}

const RUN_COLS = `id, code, period_start, period_end, status, total_regular_hours,
  total_overtime_hours, total_leave_days, total_gross, worker_count, approved_by, approved_at, version, created_at`;
const LINE_COLS = `id, user_id, regular_hours, overtime_hours, days_worked, leave_days, leave_pay,
  hourly_rate, overtime_multiplier, standard_daily_hours, gross_pay, has_rate`;

const DEFAULT_OT_MULTIPLIER = 1.5;
const DEFAULT_STD_HOURS = 8;

@Injectable()
export class PayrollService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new BadRequestException('No active organization');
    return ctx.orgId;
  }

  // ── Wage rates ────────────────────────────────────────────────────────────

  async listWageRates(ctx: Ctx): Promise<WageRate[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select id, user_id, hourly_rate, overtime_multiplier, standard_daily_hours, currency, version
             from wage_rates order by created_at asc`,
        )
        .then((r) => r.rows as WageRate[]),
    );
  }

  async upsertWageRate(ctx: Ctx, userId: string, dto: UpsertWageRateDto): Promise<WageRate> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const member = (await client.query(`select 1 from memberships where user_id = $1 limit 1`, [userId])).rows.length;
      if (!member) throw new BadRequestException('User is not a member of this organization');
      const row = (
        await client.query(
          `insert into wage_rates (org_id, user_id, hourly_rate, overtime_multiplier, standard_daily_hours, currency, created_by)
             values (current_org_id(), $1, $2, $3, $4, coalesce($5,'INR'), current_user_id())
           on conflict (org_id, user_id) do update set
             hourly_rate = excluded.hourly_rate,
             overtime_multiplier = excluded.overtime_multiplier,
             standard_daily_hours = excluded.standard_daily_hours,
             currency = excluded.currency,
             version = wage_rates.version + 1
           returning id, user_id, hourly_rate, overtime_multiplier, standard_daily_hours, currency, version`,
          [
            userId,
            dto.hourlyRate,
            dto.overtimeMultiplier ?? DEFAULT_OT_MULTIPLIER,
            dto.standardDailyHours ?? DEFAULT_STD_HOURS,
            dto.currency ?? null,
          ],
        )
      ).rows[0] as WageRate;
      await this.audit(client, 'wage_rate.upsert', row.id);
      return row;
    });
  }

  // ── Payroll runs ──────────────────────────────────────────────────────────

  async listRuns(ctx: Ctx): Promise<PayrollRun[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${RUN_COLS} from payroll_runs order by created_at desc`).then((r) => r.rows as PayrollRun[]),
    );
  }

  async getRun(ctx: Ctx, id: string): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const run = (await client.query(`select ${RUN_COLS} from payroll_runs where id = $1`, [id])).rows[0] as PayrollRun | undefined;
      if (!run) throw new NotFoundException('Payroll run not found');
      const lines = (await client.query(`select ${LINE_COLS} from payroll_lines where run_id = $1 order by user_id`, [id]))
        .rows as PayrollLine[];
      return { run, lines };
    });
  }

  async createRun(ctx: Ctx, dto: CreatePayrollRunDto): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
    const orgId = this.requireOrg(ctx);
    const periodStart = dto.periodStart.slice(0, 10);
    const periodEnd = dto.periodEnd.slice(0, 10);
    if (periodEnd < periodStart) throw new BadRequestException('periodEnd must not precede periodStart');

    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const seq = await this.nextSeq(client);
          const code = `PAY-${String(seq).padStart(3, '0')}`;
          const run = (
            await client.query(
              `insert into payroll_runs (org_id, code, period_start, period_end, created_by)
                 values (current_org_id(), $1, $2, $3, current_user_id()) returning ${RUN_COLS}`,
              [code, periodStart, periodEnd],
            )
          ).rows[0] as PayrollRun;
          const lines = await this.generateLines(client, run.id, periodStart, periodEnd);
          const updated = await this.rollupRun(client, run.id);
          await this.audit(client, 'payroll_run.create', run.id);
          return { run: updated, lines };
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a payroll code — please retry');
  }

  async regenerate(ctx: Ctx, id: string, expectedVersion: number): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const run = (await client.query(`select ${RUN_COLS} from payroll_runs where id = $1 for update`, [id]))
        .rows[0] as PayrollRun | undefined;
      if (!run) throw new NotFoundException('Payroll run not found');
      if (run.version !== expectedVersion) throw new ConflictException('Run changed — refetch and retry');
      if (run.status !== 'draft') throw new BadRequestException('Only a draft run can be regenerated');

      await client.query(`delete from payroll_lines where run_id = $1`, [id]);
      const lines = await this.generateLines(client, id, run.period_start.slice(0, 10), run.period_end.slice(0, 10));
      await client.query(`update payroll_runs set version = version + 1 where id = $1`, [id]);
      const updated = await this.rollupRun(client, id);
      await this.audit(client, 'payroll_run.regenerate', id);
      return { run: updated, lines };
    });
  }

  async approve(ctx: Ctx, id: string, expectedVersion: number): Promise<PayrollRun> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const run = (await client.query(`select ${RUN_COLS} from payroll_runs where id = $1 for update`, [id]))
        .rows[0] as PayrollRun | undefined;
      if (!run) throw new NotFoundException('Payroll run not found');
      if (run.version !== expectedVersion) throw new ConflictException('Run changed — refetch and retry');
      if (run.status !== 'draft') throw new BadRequestException('Run is already approved');

      const updated = (
        await client.query(
          `update payroll_runs set status = 'approved', approved_by = current_user_id(), approved_at = now(),
             version = version + 1 where id = $1 and version = $2 returning ${RUN_COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as PayrollRun | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'payroll_run.approve', id);
      return updated;
    });
  }

  /** CSV export of an APPROVED run — the payable artifact. */
  async exportCsv(ctx: Ctx, id: string): Promise<{ filename: string; csv: string }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const run = (await client.query(`select ${RUN_COLS} from payroll_runs where id = $1`, [id]))
        .rows[0] as PayrollRun | undefined;
      if (!run) throw new NotFoundException('Payroll run not found');
      if (run.status !== 'approved') throw new BadRequestException('Only an approved run can be exported');

      const lines = (
        await client.query(
          `select l.*, u.display_name, u.email
             from payroll_lines l join app_users u on u.id = l.user_id
            where l.run_id = $1 order by u.display_name`,
          [id],
        )
      ).rows as Array<PayrollLine & { display_name: string | null; email: string | null }>;

      const csv = toCsv(
        ['worker', 'email', 'days_worked', 'regular_hours', 'overtime_hours', 'leave_days', 'leave_pay', 'hourly_rate', 'overtime_multiplier', 'gross_pay', 'has_rate'],
        lines.map((l) => [
          l.display_name ?? l.user_id,
          l.email ?? '',
          l.days_worked,
          l.regular_hours,
          l.overtime_hours,
          l.leave_days,
          l.leave_pay,
          l.hourly_rate,
          l.overtime_multiplier,
          l.gross_pay,
          l.has_rate ? 'yes' : 'no',
        ]),
      );
      return { filename: `${run.code}_${run.period_start.slice(0, 10)}_${run.period_end.slice(0, 10)}.csv`, csv };
    });
  }

  // ── internals ───────────────────────────────────────────────────────────────

  private async generateLines(
    client: PoolClient,
    runId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<PayrollLine[]> {
    const records = (
      await client.query(
        `select user_id, check_in_at, check_out_at
           from attendance
          where status = 'checked_out' and check_out_at is not null
            and check_in_at::date between $1 and $2`,
        [periodStart, periodEnd],
      )
    ).rows as AttendanceRecord[];

    const rates = new Map<string, { hourly: number; mult: number; std: number }>();
    const rateRows = (
      await client.query(`select user_id, hourly_rate, overtime_multiplier, standard_daily_hours from wage_rates`)
    ).rows as Array<{ user_id: string; hourly_rate: string; overtime_multiplier: string; standard_daily_hours: string }>;
    for (const r of rateRows) {
      rates.set(r.user_id, {
        hourly: Number(r.hourly_rate),
        mult: Number(r.overtime_multiplier),
        std: Number(r.standard_daily_hours),
      });
    }

    // Approved PAID leave overlapping the period, and the period's holidays, so
    // the in-period paid-leave days can be recomputed weekend/holiday-aware.
    const leaveSpans = (
      await client.query(
        `select lr.user_id,
                to_char(lr.start_date, 'YYYY-MM-DD') as start_date,
                to_char(lr.end_date, 'YYYY-MM-DD') as end_date
           from leave_requests lr join leave_types lt on lt.id = lr.leave_type_id
          where lr.status = 'approved' and lt.paid
            and lr.start_date <= $2 and lr.end_date >= $1`,
        [periodStart, periodEnd],
      )
    ).rows as Array<{ user_id: string; start_date: string; end_date: string }>;
    const holidayRows = (
      await client.query(
        `select to_char(holiday_date, 'YYYY-MM-DD') as d from holidays where holiday_date between $1 and $2`,
        [periodStart, periodEnd],
      )
    ).rows as { d: string }[];
    const holidaySet = new Set(holidayRows.map((h) => h.d));

    const leaveByUser = new Map<string, number>();
    for (const s of leaveSpans) {
      const from = s.start_date > periodStart ? s.start_date : periodStart; // clamp to period
      const to = s.end_date < periodEnd ? s.end_date : periodEnd;
      const days = workingDaysBetween(from, to, holidaySet);
      if (days > 0) leaveByUser.set(s.user_id, round2((leaveByUser.get(s.user_id) ?? 0) + days));
    }

    const perUser = aggregateDailyHours(records, periodStart, periodEnd);
    const userIds = new Set<string>([...perUser.keys(), ...leaveByUser.keys()]);
    const inserted: PayrollLine[] = [];
    for (const userId of userIds) {
      const rate = rates.get(userId);
      const terms = {
        hourlyRate: rate?.hourly ?? 0,
        overtimeMultiplier: rate?.mult ?? DEFAULT_OT_MULTIPLIER,
        standardDailyHours: rate?.std ?? DEFAULT_STD_HOURS,
      };
      const line = computeLine(perUser.get(userId) ?? [], terms);
      const leaveDays = leaveByUser.get(userId) ?? 0;
      const leaveAmount = leavePay(leaveDays, terms.hourlyRate, terms.standardDailyHours);
      const gross = round4(line.grossPay + leaveAmount);
      const row = (
        await client.query(
          `insert into payroll_lines
             (org_id, run_id, user_id, regular_hours, overtime_hours, days_worked, leave_days, leave_pay,
              hourly_rate, overtime_multiplier, standard_daily_hours, gross_pay, has_rate)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning ${LINE_COLS}`,
          [
            runId, userId, line.regularHours, line.overtimeHours, line.daysWorked, leaveDays, leaveAmount,
            terms.hourlyRate, terms.overtimeMultiplier, terms.standardDailyHours, gross, !!rate,
          ],
        )
      ).rows[0] as PayrollLine;
      inserted.push(row);
    }
    return inserted;
  }

  private async rollupRun(client: PoolClient, runId: string): Promise<PayrollRun> {
    const agg = (
      await client.query(
        `select coalesce(sum(regular_hours),0) as reg, coalesce(sum(overtime_hours),0) as ot,
                coalesce(sum(leave_days),0) as leave_days, coalesce(sum(gross_pay),0) as gross, count(*)::int as n
           from payroll_lines where run_id = $1`,
        [runId],
      )
    ).rows[0] as { reg: string; ot: string; leave_days: string; gross: string; n: number };
    return (
      await client.query(
        `update payroll_runs set total_regular_hours = $2, total_overtime_hours = $3,
           total_leave_days = $4, total_gross = $5, worker_count = $6 where id = $1 returning ${RUN_COLS}`,
        [runId, round2(Number(agg.reg)), round2(Number(agg.ot)), round2(Number(agg.leave_days)), round4(Number(agg.gross)), agg.n],
      )
    ).rows[0] as PayrollRun;
  }

  private async nextSeq(client: PoolClient): Promise<number> {
    const m = Number(
      (
        (
          await client.query(
            `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m
               from payroll_runs where org_id = current_org_id()`,
          )
        ).rows[0] as { m: number }
      ).m,
    );
    return m + 1;
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'payroll', $2)`,
      [action, resourceId],
    );
  }
}
