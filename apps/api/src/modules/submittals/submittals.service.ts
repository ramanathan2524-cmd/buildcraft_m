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
  AddRevisionDto,
  CreateSubmittalDto,
  ReviewRevisionDto,
  UpdateSubmittalDto,
} from './dto/submittals.dto';
import {
  buildSubmittalReviewWorklist,
  SubmittalWorklistItem,
  SubmittalWorklistRow,
} from './submittals.util';

export interface Submittal {
  id: string;
  project_id: string;
  number: string;
  title: string;
  spec_section: string | null;
  submittal_type: string;
  status: string;
  ball_in_court: string | null;
  required_by: string | null;
  current_revision_id: string | null;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface Revision {
  id: string;
  submittal_id: string;
  revision: string;
  media_asset_id: string | null;
  notes: string | null;
  status: string;
  disposition: string | null;
  review_notes: string | null;
  submitted_by: string | null;
  reviewed_by: string | null;
  version: number;
  created_at: string;
}

const SUB_COLS = `id, project_id, number, title, spec_section, submittal_type, status,
  ball_in_court, required_by, current_revision_id, created_by, version, created_at`;
const REV_COLS = `id, submittal_id, revision, media_asset_id, notes, status, disposition,
  review_notes, submitted_by, reviewed_by, version, created_at`;

/** Dispositions that accept the submittal and close it. */
const ACCEPTING = new Set(['approved', 'approved_as_noted']);

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class SubmittalsService {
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

  // --- Submittal header --------------------------------------------------
  async create(ctx: Ctx, dto: CreateSubmittalDto): Promise<Submittal> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (dto.ballInCourt && !(await this.isProjectMember(client, dto.projectId, dto.ballInCourt))) {
            throw new BadRequestException('ballInCourt is not a member of this project');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                   from submittals where project_id = $1`,
                [dto.projectId],
              )).rows[0] as { m: number }
            ).m,
          );
          const number = `SUB-${String(maxSeq + 1).padStart(3, '0')}`;
          return (
            await client.query(
              `insert into submittals (org_id, project_id, number, title, spec_section, submittal_type, ball_in_court, required_by, created_by)
                 values (current_org_id(), $1, $2, $3, $4, coalesce($5,'shop_drawing'), $6, $7, current_user_id())
               returning ${SUB_COLS}`,
              [dto.projectId, number, dto.title, dto.specSection ?? null, dto.submittalType ?? null, dto.ballInCourt ?? null, dto.requiredBy ?? null],
            )
          ).rows[0] as Submittal;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a submittal number — please retry');
  }

  async list(ctx: Ctx, projectId: string): Promise<Submittal[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${SUB_COLS} from submittals where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Submittal[]),
    );
  }

  /**
   * The actionable review worklist: open submittals with a `required_by` that are
   * overdue or due soon, most-urgent-first. `scope: 'mine'` narrows to submittals
   * where the caller holds the ball; `projectId` narrows to one project.
   */
  async reviewDue(ctx: Ctx, opts: { projectId?: string; scope?: string } = {}): Promise<SubmittalWorklistItem[]> {
    const orgId = this.requireOrg(ctx);
    const now = new Date().toISOString();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where: string[] = [`status = 'open'`, `required_by is not null`];
      const params: unknown[] = [];
      if (opts.projectId) {
        params.push(opts.projectId);
        where.push(`project_id = $${params.length}`);
      }
      if (opts.scope === 'mine') {
        params.push(ctx.userId);
        where.push(`ball_in_court = $${params.length}`);
      }
      const rows = (
        await client.query(
          `select id, number, title, project_id, submittal_type, ball_in_court, status, required_by
             from submittals where ${where.join(' and ')}`,
          params,
        )
      ).rows as SubmittalWorklistRow[];
      return buildSubmittalReviewWorklist(rows, now);
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ submittal: Submittal; revisions: Revision[]; latestDisposition: string | null }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const submittal = (await client.query(`select ${SUB_COLS} from submittals where id = $1`, [id])).rows[0] as Submittal | undefined;
      if (!submittal) return undefined;
      const revisions = (await client.query(`select ${REV_COLS} from submittal_revisions where submittal_id = $1 order by created_at`, [id])).rows as Revision[];
      const reviewed = revisions.filter((r) => r.status === 'reviewed');
      const latestDisposition = reviewed.length ? reviewed[reviewed.length - 1].disposition : null;
      return { submittal, revisions, latestDisposition };
    });
    if (!res) throw new NotFoundException('Submittal not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdateSubmittalDto, expectedVersion: number): Promise<Submittal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select project_id, status, version from submittals where id = $1', [id])).rows[0] as
        | { project_id: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Submittal not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Submittal changed — refetch and retry');
      if (dto.ballInCourt && !(await this.isProjectMember(client, cur.project_id, dto.ballInCourt))) {
        throw new BadRequestException('ballInCourt is not a member of this project');
      }
      const updated = (
        await client.query(
          `update submittals set
             title = coalesce($2, title),
             spec_section = coalesce($3, spec_section),
             ball_in_court = case when $4::boolean then $5 else ball_in_court end,
             required_by = coalesce($6, required_by),
             version = version + 1
           where id = $1 and version = $7 returning ${SUB_COLS}`,
          [id, dto.title ?? null, dto.specSection ?? null, dto.ballInCourt !== undefined, dto.ballInCourt ?? null, dto.requiredBy ?? null, expectedVersion],
        )
      ).rows[0] as Submittal | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  // --- Revisions (resubmittals) -----------------------------------------
  async addRevision(ctx: Ctx, submittalId: string, dto: AddRevisionDto): Promise<Revision> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const sub = (await client.query('select project_id, status from submittals where id = $1', [submittalId])).rows[0] as
            | { project_id: string; status: string }
            | undefined;
          if (!sub) throw new NotFoundException('Submittal not found');
          if (!(await this.isProjectMember(client, sub.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (sub.status !== 'open') throw new BadRequestException('Submittal is closed — reopen is not supported');
          // Only one revision may be in flight (draft/submitted) at a time.
          const open = (await client.query(`select 1 from submittal_revisions where submittal_id = $1 and status <> 'reviewed' limit 1`, [submittalId])).rows.length;
          if (open) throw new BadRequestException('A revision is already in progress on this submittal');
          if (dto.mediaAssetId) {
            const ok = (await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, sub.project_id])).rows.length;
            if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
          }
          const count = Number(
            ((await client.query('select count(*)::int as c from submittal_revisions where submittal_id = $1', [submittalId])).rows[0] as { c: number }).c,
          );
          const revision = String(count); // 0,1,2…
          return (
            await client.query(
              `insert into submittal_revisions (org_id, submittal_id, revision, media_asset_id, notes, created_by)
                 values (current_org_id(), $1, $2, $3, $4, current_user_id()) returning ${REV_COLS}`,
              [submittalId, revision, dto.mediaAssetId ?? null, dto.notes ?? null],
            )
          ).rows[0] as Revision;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a revision — please retry');
  }

  /** Submit a draft revision for review: ball-in-court passes to the reviewer. */
  async submitRevision(ctx: Ctx, revisionId: string, expectedVersion: number): Promise<Revision> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select submittal_id, status, version from submittal_revisions where id = $1', [revisionId])).rows[0] as
        | { submittal_id: string; status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Revision not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Revision changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Only a draft revision can be submitted');
      const updated = (
        await client.query(
          `update submittal_revisions set status = 'submitted', submitted_by = current_user_id(), submitted_at = now(),
             version = version + 1 where id = $1 and version = $2 returning ${REV_COLS}`,
          [revisionId, expectedVersion],
        )
      ).rows[0] as Revision | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'submittal.submitted', 'submittal_revision', $1)`,
        [revisionId],
      );
      return updated;
    });
  }

  /**
   * Review a submitted revision with a disposition (maker-checker: the reviewer
   * may not be the person who submitted it). An accepting disposition closes the
   * submittal and makes this its current revision; revise/reject sends the ball
   * back to the submittal's author for a resubmittal.
   */
  async reviewRevision(ctx: Ctx, revisionId: string, dto: ReviewRevisionDto, expectedVersion: number): Promise<Revision> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select submittal_id, status, submitted_by, version from submittal_revisions where id = $1', [revisionId])
      ).rows[0] as { submittal_id: string; status: string; submitted_by: string | null; version: number } | undefined;
      if (!cur) throw new NotFoundException('Revision not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Revision changed — refetch and retry');
      if (cur.status !== 'submitted') throw new BadRequestException('Only a submitted revision can be reviewed');
      if (cur.submitted_by === ctx.userId) throw new ForbiddenException('The submitter cannot review their own revision (maker-checker)');

      const updated = (
        await client.query(
          `update submittal_revisions set status = 'reviewed', disposition = $2, review_notes = $3,
             reviewed_by = current_user_id(), reviewed_at = now(), version = version + 1
           where id = $1 and version = $4 returning ${REV_COLS}`,
          [revisionId, dto.disposition, dto.reviewNotes ?? null, expectedVersion],
        )
      ).rows[0] as Revision | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');

      // Author of the submittal (for ball-in-court on a revise/reject).
      const author = (await client.query('select created_by from submittals where id = $1', [cur.submittal_id])).rows[0] as { created_by: string | null };
      if (ACCEPTING.has(dto.disposition)) {
        await client.query(`update submittals set status = 'closed', current_revision_id = $2 where id = $1`, [cur.submittal_id, revisionId]);
      } else {
        await client.query(`update submittals set ball_in_court = $2 where id = $1`, [cur.submittal_id, author.created_by]);
      }
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'submittal_revision', $1)`,
        [revisionId, `submittal.${dto.disposition}`],
      );
      return updated;
    });
  }
}
