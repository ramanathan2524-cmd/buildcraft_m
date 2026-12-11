import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DatabaseError } from 'pg';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreateDrawingDto, CreateRevisionDto } from './dto/drawings.dto';
import {
  buildDrawingRegister,
  type DrawingRegister,
  type DrawingRow,
  type DrawingRevisionRow,
} from './drawings.util';

export interface Drawing {
  id: string;
  project_id: string;
  number: string;
  title: string;
  discipline: string;
  status: string;
  current_revision_id: string | null;
  version: number;
  created_at: string;
}
export interface Revision {
  id: string;
  drawing_id: string;
  revision: string;
  media_asset_id: string | null;
  status: string;
  notes: string | null;
  approved_by: string | null;
  created_at: string;
  superseded?: boolean;
}

const D_COLS = `id, project_id, number, title, discipline, status, current_revision_id, version, created_at`;
const R_COLS = `id, drawing_id, revision, media_asset_id, status, notes, approved_by, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class DrawingsService {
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

  async create(ctx: Ctx, dto: CreateDrawingDto): Promise<Drawing> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      try {
        return (
          await client.query(
            `insert into drawings (org_id, project_id, number, title, discipline, created_by)
               values (current_org_id(), $1, $2, $3, coalesce($4,'other'), current_user_id())
             returning ${D_COLS}`,
            [dto.projectId, dto.number, dto.title, dto.discipline ?? null],
          )
        ).rows[0] as Drawing;
      } catch (e) {
        if ((e as DatabaseError).code === '23505') {
          throw new ConflictException(`Drawing number ${dto.number} already exists on this project`);
        }
        throw e;
      }
    });
  }

  async list(ctx: Ctx, projectId: string): Promise<Drawing[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${D_COLS} from drawings where project_id = $1 order by number`, [projectId])
        .then((r) => r.rows as Drawing[]),
    );
  }

  /**
   * The controlled-document register for a project: each drawing with its
   * current approved revision, latest revision, pending-change flag and counts,
   * plus project totals by discipline. Read-only; the maths is the pure
   * buildDrawingRegister helper.
   */
  async register(ctx: Ctx, projectId: string): Promise<DrawingRegister> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const drawings = (
        await client.query(
          `select id, number, title, discipline, status, current_revision_id from drawings where project_id = $1`,
          [projectId],
        )
      ).rows as DrawingRow[];
      const revisions = (
        await client.query(
          `select r.id, r.drawing_id, r.revision, r.status, r.created_at
             from drawing_revisions r join drawings d on d.id = r.drawing_id
            where d.project_id = $1`,
          [projectId],
        )
      ).rows as DrawingRevisionRow[];
      return buildDrawingRegister(drawings, revisions);
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ drawing: Drawing; revisions: Revision[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const drawing = (await client.query(`select ${D_COLS} from drawings where id = $1`, [id]))
        .rows[0] as Drawing | undefined;
      if (!drawing) throw new NotFoundException('Drawing not found');
      const revisions = (
        await client.query(`select ${R_COLS} from drawing_revisions where drawing_id = $1 order by created_at`, [id])
      ).rows as Revision[];
      for (const r of revisions) r.superseded = r.status === 'superseded';
      return { drawing, revisions };
    });
  }

  async addRevision(ctx: Ctx, drawingId: string, dto: CreateRevisionDto): Promise<Revision> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const drawing = (await client.query(`select id, project_id from drawings where id = $1`, [drawingId]))
        .rows[0] as { id: string; project_id: string } | undefined;
      if (!drawing) throw new NotFoundException('Drawing not found');
      if (dto.mediaAssetId) {
        const ok = (
          await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, drawing.project_id])
        ).rows.length;
        if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
      }
      try {
        return (
          await client.query(
            `insert into drawing_revisions (org_id, drawing_id, revision, media_asset_id, notes, created_by)
               values (current_org_id(), $1, $2, $3, $4, current_user_id())
             returning ${R_COLS}`,
            [drawingId, dto.revision, dto.mediaAssetId ?? null, dto.notes ?? null],
          )
        ).rows[0] as Revision;
      } catch (e) {
        if ((e as DatabaseError).code === '23505') {
          throw new ConflictException(`Revision ${dto.revision} already exists for this drawing`);
        }
        throw e;
      }
    });
  }

  /** Approve a revision; the previously approved revision is superseded. */
  async approveRevision(ctx: Ctx, drawingId: string, revisionId: string): Promise<Revision> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rev = (
        await client.query(`select id, status from drawing_revisions where id = $1 and drawing_id = $2`, [revisionId, drawingId])
      ).rows[0] as { id: string; status: string } | undefined;
      if (!rev) throw new NotFoundException('Revision not found');
      if (rev.status === 'approved') throw new ConflictException('Revision is already approved');
      if (rev.status === 'superseded') throw new BadRequestException('Cannot approve a superseded revision');

      // Supersede any currently-approved revision of this drawing.
      await client.query(
        `update drawing_revisions set status = 'superseded'
           where drawing_id = $1 and status = 'approved'`,
        [drawingId],
      );
      const approved = (
        await client.query(
          `update drawing_revisions set status = 'approved', approved_by = current_user_id(), approved_at = now()
             where id = $1 returning ${R_COLS}`,
          [revisionId],
        )
      ).rows[0] as Revision;
      await client.query(
        `update drawings set current_revision_id = $2, status = 'approved', version = version + 1 where id = $1`,
        [drawingId, revisionId],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'drawing.revision.approve', 'drawing_revision', $1)`,
        [revisionId],
      );
      return approved;
    });
  }
}
