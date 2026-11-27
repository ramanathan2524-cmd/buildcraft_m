import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreateMrDto, CreateVendorDto, DecideMrDto } from './dto/procurement.dto';

export interface Vendor {
  id: string;
  name: string;
  contact_email: string | null;
  phone: string | null;
  status: string;
}
export interface MaterialRequest {
  id: string;
  project_id: string;
  number: string;
  title: string;
  status: string;
  needed_by: string | null;
  requested_by: string | null;
  approved_by: string | null;
  reject_reason: string | null;
  version: number;
  created_at: string;
}
export interface MrItem {
  id: string;
  description: string;
  quantity: string;
  unit: string;
}

const MR_COLS = `id, project_id, number, title, status, needed_by, requested_by, approved_by,
  reject_reason, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ProcurementService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isProjectMember(client: PoolClient, projectId: string, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from project_members where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  // --- Vendors -------------------------------------------------------------
  async createVendor(ctx: Ctx, dto: CreateVendorDto): Promise<Vendor> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      try {
        return (
          await client.query(
            `insert into vendors (org_id, name, contact_email, phone, created_by)
               values (current_org_id(), $1, $2, $3, current_user_id())
             returning id, name, contact_email, phone, status`,
            [dto.name, dto.contactEmail ?? null, dto.phone ?? null],
          )
        ).rows[0] as Vendor;
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('Vendor name already exists');
        throw e;
      }
    });
  }

  async listVendors(ctx: Ctx): Promise<Vendor[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select id, name, contact_email, phone, status from vendors order by name`).then((r) => r.rows as Vendor[]),
    );
  }

  // --- Material requests ---------------------------------------------------
  async createMr(ctx: Ctx, dto: CreateMrDto): Promise<MaterialRequest> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                   from material_requests where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `MR-${String(maxSeq + 1).padStart(3, '0')}`;
          const mr = (
            await client.query(
              `insert into material_requests (org_id, project_id, number, title, needed_by, notes, requested_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, current_user_id())
               returning ${MR_COLS}`,
              [dto.projectId, number, dto.title, dto.neededBy ?? null, dto.notes ?? null],
            )
          ).rows[0] as MaterialRequest;
          for (const it of dto.items) {
            await client.query(
              `insert into material_request_items (org_id, mr_id, description, quantity, unit)
                 values (current_org_id(), $1, $2, $3, coalesce($4,'nos'))`,
              [mr.id, it.description, it.quantity, it.unit ?? null],
            );
          }
          return mr;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an MR number — please retry');
  }

  async listMrs(ctx: Ctx, projectId: string): Promise<MaterialRequest[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${MR_COLS} from material_requests where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as MaterialRequest[]),
    );
  }

  async getMr(ctx: Ctx, id: string): Promise<{ mr: MaterialRequest; items: MrItem[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const mr = (await client.query(`select ${MR_COLS} from material_requests where id = $1`, [id])).rows[0] as MaterialRequest | undefined;
      if (!mr) throw new NotFoundException('Material request not found');
      const items = (await client.query(`select id, description, quantity, unit from material_request_items where mr_id = $1 order by created_at`, [id])).rows as MrItem[];
      return { mr, items };
    });
  }

  async submitMr(ctx: Ctx, id: string, expectedVersion: number): Promise<MaterialRequest> {
    return this.transition(ctx, id, expectedVersion, 'draft', 'submitted');
  }

  async approveMr(ctx: Ctx, id: string, expectedVersion: number): Promise<MaterialRequest> {
    const mr = await this.transition(ctx, id, expectedVersion, 'submitted', 'approved');
    return mr;
  }

  async rejectMr(ctx: Ctx, id: string, dto: DecideMrDto, expectedVersion: number): Promise<MaterialRequest> {
    return this.transition(ctx, id, expectedVersion, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(
    ctx: Ctx,
    id: string,
    expectedVersion: number,
    from: string,
    to: string,
    rejectReason?: string,
  ): Promise<MaterialRequest> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from material_requests where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Material request not found');
      if (cur.version !== expectedVersion) throw new ConflictException('MR changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);

      const decided = to === 'approved' || to === 'rejected';
      const updated = (
        await client.query(
          `update material_requests set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1
           where id = $1 and version = $4 returning ${MR_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as MaterialRequest | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      if (decided) {
        await client.query(
          `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
             values (current_org_id(), current_user_id(), $2, 'material_request', $1)`,
          [id, `mr.${to}`],
        );
      }
      return updated;
    });
  }
}
