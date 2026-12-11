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
  ApproveInspectionDto,
  CreateInspectionDto,
  CreateTemplateDto,
  RespondItemDto,
} from './dto/inspection.dto';
import { inspectionAnalytics, InspectionAnalytics, InspectionAnalyticsRow } from './inspections.util';

export interface Inspection {
  id: string;
  project_id: string;
  template_id: string | null;
  parent_inspection_id: string | null;
  title: string;
  status: string;
  inspector_id: string | null;
  signature: string | null;
  signed_by: string | null;
  version: number;
  created_at: string;
}
export interface InspectionItem {
  id: string;
  text: string;
  response: string;
  comment: string | null;
  media_asset_id: string | null;
  order_index: number;
}

const INSP_COLS = `id, project_id, template_id, parent_inspection_id, title, status,
  inspector_id, signature, signed_by, version, created_at`;
const ITEM_COLS = `id, text, response, comment, media_asset_id, order_index`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class InspectionsService {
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

  // --- Templates -----------------------------------------------------------
  async createTemplate(ctx: Ctx, dto: CreateTemplateDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const tmpl = (
        await client.query(
          `insert into inspection_templates (org_id, name, description, created_by)
             values (current_org_id(), $1, $2, current_user_id())
           returning id, name, description, active, created_at`,
          [dto.name, dto.description ?? null],
        )
      ).rows[0] as Record<string, unknown>;
      for (let i = 0; i < dto.items.length; i++) {
        await client.query(
          `insert into inspection_template_items (org_id, template_id, text, order_index)
             values (current_org_id(), $1, $2, $3)`,
          [tmpl.id, dto.items[i], i],
        );
      }
      return { ...tmpl, itemCount: dto.items.length };
    });
  }

  async listTemplates(ctx: Ctx) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select t.id, t.name, t.description, t.active, t.created_at,
                  count(i.id)::int as item_count
             from inspection_templates t
             left join inspection_template_items i on i.template_id = t.id
            group by t.id order by t.created_at desc`,
        )
        .then((r) => r.rows),
    );
  }

  // --- Inspections ---------------------------------------------------------
  async create(ctx: Ctx, dto: CreateInspectionDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      const tmpl = (
        await client.query(`select id, name from inspection_templates where id = $1`, [dto.templateId])
      ).rows[0] as { id: string; name: string } | undefined;
      if (!tmpl) throw new BadRequestException('Template not found');

      const insp = (
        await client.query(
          `insert into inspections (org_id, project_id, template_id, title, inspector_id)
             values (current_org_id(), $1, $2, $3, current_user_id())
           returning ${INSP_COLS}`,
          [dto.projectId, dto.templateId, dto.title ?? tmpl.name],
        )
      ).rows[0] as Inspection;

      await this.copyTemplateItems(client, dto.templateId, insp.id);
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'inspection.create', 'inspection', $1)`,
        [insp.id],
      );
      return this.loadDetail(client, insp.id);
    });
  }

  private async copyTemplateItems(client: PoolClient, templateId: string, inspectionId: string) {
    await client.query(
      `insert into inspection_items (org_id, inspection_id, template_item_id, text, order_index)
         select current_org_id(), $1, ti.id, ti.text, ti.order_index
           from inspection_template_items ti where ti.template_id = $2 order by ti.order_index`,
      [inspectionId, templateId],
    );
  }

  private async loadDetail(client: PoolClient, id: string) {
    const insp = (await client.query(`select ${INSP_COLS} from inspections where id = $1`, [id]))
      .rows[0] as Inspection | undefined;
    if (!insp) throw new NotFoundException('Inspection not found');
    const items = (
      await client.query(`select ${ITEM_COLS} from inspection_items where inspection_id = $1 order by order_index`, [id])
    ).rows as InspectionItem[];
    return { inspection: insp, items };
  }

  async list(ctx: Ctx, projectId: string): Promise<Inspection[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${INSP_COLS} from inspections where project_id = $1 order by created_at desc`, [projectId])
        .then((r) => r.rows as Inspection[]),
    );
  }

  /**
   * Inspection quality analytics for a project — pass rate, first-pass yield,
   * re-inspection rate and the status mix, overall and per template. Read-only;
   * the maths lives in the pure inspectionAnalytics helper.
   */
  async analytics(ctx: Ctx, projectId: string): Promise<InspectionAnalytics> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `select status, template_id, parent_inspection_id from inspections where project_id = $1`,
          [projectId],
        )
      ).rows as InspectionAnalyticsRow[];
      return inspectionAnalytics(rows);
    });
  }

  async get(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => this.loadDetail(client, id));
  }

  async respondItem(ctx: Ctx, inspectionId: string, itemId: string, dto: RespondItemDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const insp = (await client.query(`select status, project_id from inspections where id = $1`, [inspectionId]))
        .rows[0] as { status: string; project_id: string } | undefined;
      if (!insp) throw new NotFoundException('Inspection not found');
      if (insp.status !== 'draft') throw new ConflictException('Only draft inspections can be edited');
      if (dto.mediaAssetId) {
        const ok = (
          await client.query('select 1 from media_assets where id = $1 and project_id = $2', [dto.mediaAssetId, insp.project_id])
        ).rows.length;
        if (!ok) throw new BadRequestException('mediaAssetId not found on this project');
      }
      const row = (
        await client.query(
          `update inspection_items set response = $3, comment = $4, media_asset_id = $5
             where id = $1 and inspection_id = $2 returning ${ITEM_COLS}`,
          [itemId, inspectionId, dto.response, dto.comment ?? null, dto.mediaAssetId ?? null],
        )
      ).rows[0] as InspectionItem | undefined;
      if (!row) throw new NotFoundException('Inspection item not found');
      return row;
    });
  }

  async submit(ctx: Ctx, id: string, expectedVersion: number) {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const insp = (await client.query(`select status, version from inspections where id = $1`, [id]))
        .rows[0] as { status: string; version: number } | undefined;
      if (!insp) throw new NotFoundException('Inspection not found');
      if (insp.version !== expectedVersion) throw new ConflictException('Inspection changed — refetch and retry');
      if (insp.status !== 'draft') throw new BadRequestException(`Cannot submit from status ${insp.status}`);
      const pending = (
        await client.query(`select count(*)::int as n from inspection_items where inspection_id = $1 and response = 'pending'`, [id])
      ).rows[0] as { n: number };
      if (pending.n > 0) throw new BadRequestException(`${pending.n} item(s) still unanswered`);

      const updated = (
        await client.query(
          `update inspections set status = 'submitted', version = version + 1
             where id = $1 and version = $2 returning ${INSP_COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as Inspection | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async approve(ctx: Ctx, id: string, dto: ApproveInspectionDto, expectedVersion: number) {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const insp = (await client.query(`select status, version from inspections where id = $1`, [id]))
        .rows[0] as { status: string; version: number } | undefined;
      if (!insp) throw new NotFoundException('Inspection not found');
      if (insp.version !== expectedVersion) throw new ConflictException('Inspection changed — refetch and retry');
      if (insp.status !== 'submitted') throw new BadRequestException('Only submitted inspections can be approved');

      const updated = (
        await client.query(
          `update inspections set status = $2, signature = $3, signed_by = current_user_id(),
             signed_at = now(), version = version + 1
           where id = $1 and version = $4 returning ${INSP_COLS}`,
          [id, dto.result, dto.signature, expectedVersion],
        )
      ).rows[0] as Inspection | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'inspection.approve', 'inspection', $1, $2)`,
        [id, JSON.stringify({ result: dto.result, signature: dto.signature })],
      );
      return updated;
    });
  }

  /** Create a follow-up inspection from a failed one; mark the original reinspect. */
  async reinspect(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const orig = (
        await client.query(`select ${INSP_COLS} from inspections where id = $1`, [id])
      ).rows[0] as Inspection | undefined;
      if (!orig) throw new NotFoundException('Inspection not found');
      if (orig.status !== 'failed') throw new BadRequestException('Only failed inspections can be reinspected');
      if (!(await this.isProjectMember(client, orig.project_id, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }

      const next = (
        await client.query(
          `insert into inspections (org_id, project_id, template_id, parent_inspection_id, title, inspector_id)
             values (current_org_id(), $1, $2, $3, $4, current_user_id())
           returning ${INSP_COLS}`,
          [orig.project_id, orig.template_id, orig.id, `${orig.title} (reinspection)`],
        )
      ).rows[0] as Inspection;
      if (orig.template_id) await this.copyTemplateItems(client, orig.template_id, next.id);
      await client.query(`update inspections set status = 'reinspect', version = version + 1 where id = $1`, [id]);
      return this.loadDetail(client, next.id);
    });
  }
}
