import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';
import { attendanceAnalytics, type AttendanceAnalytics, type AttendanceRow } from './attendance.util';

export interface AttendanceRecord {
  id: string;
  project_id: string;
  site_id: string | null;
  user_id: string;
  status: string;
  check_in_at: string;
  check_out_at: string | null;
  within_geofence: boolean | null;
  gps_exception: boolean;
  exception_reason: string | null;
}

const RETURN = `id, project_id, site_id, user_id, status, check_in_at, check_out_at,
  check_in_within_geofence as within_geofence, gps_exception, exception_reason`;

@Injectable()
export class AttendanceService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: { orgId: string | null }): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /** Self check-in. Requires active project membership (or attendance:administer). */
  async checkIn(
    ctx: { orgId: string | null; userId: string },
    dto: CheckInDto,
  ): Promise<AttendanceRecord> {
    const orgId = this.requireOrg(ctx);
    if (dto.gpsException && !dto.exceptionReason) {
      throw new BadRequestException('exceptionReason is required when gpsException is set');
    }
    const isAdmin = await this.permissions.has({ orgId, userId: ctx.userId }, 'attendance:administer');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const isMember =
        (
          await client.query(
            `select 1 from project_members
               where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
            [dto.projectId, ctx.userId],
          )
        ).rows.length > 0;
      if (!isMember && !isAdmin) {
        throw new ForbiddenException('Not a member of this project');
      }

      const open = await client.query(
        `select id from attendance
           where project_id = $1 and user_id = $2 and status = 'checked_in' limit 1`,
        [dto.projectId, ctx.userId],
      );
      if (open.rows.length > 0) {
        throw new ConflictException('Already checked in to this project — check out first');
      }

      const useGeo = !dto.gpsException && dto.lat != null && dto.lng != null;
      const lng = useGeo ? dto.lng : null;
      const lat = useGeo ? dto.lat : null;

      const rows = (
        await client.query(
          `insert into attendance
             (org_id, project_id, site_id, user_id, check_in_geo, check_in_within_geofence,
              gps_exception, exception_reason)
           values (
             current_org_id(), $1, $2, $3,
             case when $4::float8 is null or $5::float8 is null then null
                  else ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)::geography end,
             case when $4::float8 is null or $5::float8 is null or $2::uuid is null then null
                  else (select ST_Covers(s.geofence,
                                ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)::geography)
                          from sites s where s.id = $2::uuid) end,
             $6, $7)
           returning ${RETURN}`,
          [dto.projectId, dto.siteId ?? null, ctx.userId, lng, lat, dto.gpsException ?? false, dto.exceptionReason ?? null],
        )
      ).rows as AttendanceRecord[];

      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), $1, 'attendance.check_in', 'attendance', $2)`,
        [ctx.userId, rows[0].id],
      );
      return rows[0];
    });
  }

  /** Self check-out of the latest open record for a project. */
  async checkOut(
    ctx: { orgId: string | null; userId: string },
    dto: CheckOutDto,
  ): Promise<AttendanceRecord> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const useGeo = dto.lat != null && dto.lng != null;
      const lng = useGeo ? dto.lng : null;
      const lat = useGeo ? dto.lat : null;
      const rows = (
        await client.query(
          `update attendance set status = 'checked_out', check_out_at = now(),
             check_out_geo = case when $2::float8 is null or $3::float8 is null then null
               else ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography end,
             version = version + 1
           where id = (
             select id from attendance
               where user_id = current_user_id() and project_id = $1 and status = 'checked_in'
               order by check_in_at desc limit 1)
           returning ${RETURN}`,
          [dto.projectId, lng, lat],
        )
      ).rows as AttendanceRecord[];
      if (rows.length === 0) throw new NotFoundException('No open check-in for this project');
      return rows[0];
    });
  }

  /** The caller's own attendance records. */
  async listMine(
    ctx: { orgId: string | null; userId: string },
    projectId?: string,
  ): Promise<AttendanceRecord[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${RETURN} from attendance
             where user_id = current_user_id() ${projectId ? 'and project_id = $1' : ''}
             order by check_in_at desc limit 100`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as AttendanceRecord[]),
    );
  }

  /** Crew/org attendance — requires attendance:administer (enforced by guard). */
  async listForOrg(
    ctx: { orgId: string | null; userId: string },
    projectId?: string,
  ): Promise<AttendanceRecord[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${RETURN} from attendance
             ${projectId ? 'where project_id = $1' : ''}
             order by check_in_at desc limit 500`,
          projectId ? [projectId] : [],
        )
        .then((r) => r.rows as AttendanceRecord[]),
    );
  }

  /**
   * Labour analytics over the last `days` (ending now): headcount, shifts,
   * hours and a per-day histogram. Org-wide, or scoped to one project.
   * `days` is clamped to 1..180. Timestamps are returned as UTC ISO so the
   * pure helper's time maths and day bucketing are parser-independent.
   */
  async analytics(
    ctx: { orgId: string | null; userId: string },
    opts: { projectId?: string; days?: number } = {},
  ): Promise<AttendanceAnalytics & { windowStart: string; windowDays: number }> {
    const orgId = this.requireOrg(ctx);
    const days = Math.min(180, Math.max(1, Number.isFinite(opts.days) ? Math.trunc(opts.days as number) : 30));
    const startIso = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const params: unknown[] = [startIso];
    if (opts.projectId) params.push(opts.projectId);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select user_id,
                  to_char(check_in_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as check_in_at,
                  to_char(check_out_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as check_out_at,
                  gps_exception
             from attendance
            where check_in_at >= $1::date ${opts.projectId ? 'and project_id = $2' : ''}`,
          params,
        )
        .then((r) => r.rows as AttendanceRow[]),
    );
    return { windowStart: startIso, windowDays: days, ...attendanceAnalytics(rows) };
  }
}
