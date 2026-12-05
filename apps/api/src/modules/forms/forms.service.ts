import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreateSubmissionDto, CreateTemplateDto, UpdateTemplateDto } from './dto/forms.dto';
import {
  acceptsSubmissions,
  isEditable,
  submissionsToCsv,
  templateTransitionError,
  validateFieldDefs,
  validateSubmission,
  type FieldDef,
  type TemplateStatus,
} from './forms.util';

export interface FormTemplate {
  id: string;
  code: string;
  title: string;
  description: string | null;
  fields: FieldDef[];
  status: TemplateStatus;
  published_at: string | null;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface FormSubmission {
  id: string;
  template_id: string;
  template_version: number;
  project_id: string | null;
  data: Record<string, unknown>;
  submitted_by: string | null;
  created_at: string;
}

const T_COLS = `id, code, title, description, fields, status, published_at, created_by, version, created_at`;
const S_COLS = `id, template_id, template_version, project_id, data, submitted_by, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class FormsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new BadRequestException('No active organization');
    return ctx.orgId;
  }

  async listTemplates(ctx: Ctx, status?: string): Promise<FormTemplate[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const clause = status ? 'where status = $1' : '';
      const params = status ? [status] : [];
      return client
        .query(`select ${T_COLS} from form_templates ${clause} order by created_at desc`, params)
        .then((r) => r.rows as FormTemplate[]);
    });
  }

  async getTemplate(ctx: Ctx, id: string): Promise<FormTemplate> {
    const orgId = this.requireOrg(ctx);
    const row = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${T_COLS} from form_templates where id = $1`, [id]).then((r) => r.rows[0] as FormTemplate | undefined),
    );
    if (!row) throw new NotFoundException('Form template not found');
    return row;
  }

  async createTemplate(ctx: Ctx, dto: CreateTemplateDto): Promise<FormTemplate> {
    const orgId = this.requireOrg(ctx);
    if (dto.fields && dto.fields.length) {
      const errs = validateFieldDefs(dto.fields);
      if (errs.length) throw new BadRequestException(errs);
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const seq = await this.nextSeq(client);
          const code = `FORM-${String(seq).padStart(3, '0')}`;
          const row = (
            await client.query(
              `insert into form_templates (org_id, code, title, description, fields, created_by)
                 values (current_org_id(), $1, $2, $3, $4::jsonb, current_user_id())
               returning ${T_COLS}`,
              [code, dto.title, dto.description ?? null, JSON.stringify(dto.fields ?? [])],
            )
          ).rows[0] as FormTemplate;
          await this.audit(client, 'form_template.create', row.id);
          return row;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a form code — please retry');
  }

  async updateTemplate(ctx: Ctx, id: string, dto: UpdateTemplateDto, expectedVersion: number): Promise<FormTemplate> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    if (dto.fields !== undefined) {
      const errs = validateFieldDefs(dto.fields);
      if (errs.length) throw new BadRequestException(errs);
    }
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (
        await client.query(`select ${T_COLS} from form_templates where id = $1 for update`, [id])
      ).rows[0] as FormTemplate | undefined;
      if (!current) throw new NotFoundException('Form template not found');
      if (current.version !== expectedVersion) throw new ConflictException('Template changed — refetch and retry');
      if (!isEditable(current.status)) throw new BadRequestException(`A ${current.status} template cannot be edited`);

      const updated = (
        await client.query(
          `update form_templates set
             title = coalesce($2, title),
             description = coalesce($3, description),
             fields = coalesce($4::jsonb, fields),
             version = version + 1
           where id = $1 and version = $5 returning ${T_COLS}`,
          [id, dto.title ?? null, dto.description ?? null, dto.fields ? JSON.stringify(dto.fields) : null, expectedVersion],
        )
      ).rows[0] as FormTemplate | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'form_template.update', id);
      return updated;
    });
  }

  private async transition(ctx: Ctx, id: string, to: TemplateStatus, expectedVersion: number): Promise<FormTemplate> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = (
        await client.query(`select ${T_COLS} from form_templates where id = $1 for update`, [id])
      ).rows[0] as FormTemplate | undefined;
      if (!current) throw new NotFoundException('Form template not found');
      if (current.version !== expectedVersion) throw new ConflictException('Template changed — refetch and retry');
      const err = templateTransitionError(current.status, to);
      if (err) throw new BadRequestException(err);
      if (to === 'published') {
        const fieldErrs = validateFieldDefs(current.fields);
        if (fieldErrs.length) throw new BadRequestException(['cannot publish — fix the schema:', ...fieldErrs]);
      }
      const updated = (
        await client.query(
          `update form_templates set
             status = $2,
             published_at = case when $2 = 'published' then now() else published_at end,
             version = version + 1
           where id = $1 and version = $3 returning ${T_COLS}`,
          [id, to, expectedVersion],
        )
      ).rows[0] as FormTemplate | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, `form_template.${to}`, id);
      return updated;
    });
  }

  publishTemplate(ctx: Ctx, id: string, v: number) { return this.transition(ctx, id, 'published', v); }
  archiveTemplate(ctx: Ctx, id: string, v: number) { return this.transition(ctx, id, 'archived', v); }

  async listSubmissions(ctx: Ctx, templateId: string): Promise<FormSubmission[]> {
    const orgId = this.requireOrg(ctx);
    await this.getTemplate(ctx, templateId); // 404 if not in org
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${S_COLS} from form_submissions where template_id = $1 order by created_at desc`, [templateId])
        .then((r) => r.rows as FormSubmission[]),
    );
  }

  /**
   * Export a template's submissions as CSV, keyed by the template's CURRENT
   * schema (one column per field). A column a given submission has no answer
   * for (it was filed against an earlier template version) is left blank, so
   * the file has one stable shape. Staff-only (form:manage).
   */
  async exportSubmissionsCsv(ctx: Ctx, templateId: string): Promise<{ filename: string; csv: string }> {
    const orgId = this.requireOrg(ctx);
    const tpl = await this.getTemplate(ctx, templateId); // 404 if not in org
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select id, data, created_at from form_submissions where template_id = $1 order by created_at asc`, [templateId])
        .then((r) => r.rows as { id: string; data: Record<string, unknown>; created_at: string }[]),
    );
    const csv = submissionsToCsv(tpl.fields, rows);
    return { filename: `${tpl.code}_submissions.csv`, csv };
  }

  async createSubmission(ctx: Ctx, templateId: string, dto: CreateSubmissionDto): Promise<FormSubmission> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const tpl = (
        await client.query(`select ${T_COLS} from form_templates where id = $1`, [templateId])
      ).rows[0] as FormTemplate | undefined;
      if (!tpl) throw new NotFoundException('Form template not found');
      if (!acceptsSubmissions(tpl.status)) {
        throw new BadRequestException(`A ${tpl.status} template does not accept submissions`);
      }
      const result = validateSubmission(tpl.fields, dto.data);
      if (!result.ok) throw new BadRequestException(result.errors);

      // A project-scoped user (e.g. a client) must file against one of their
      // projects — they can neither see nor submit an org-wide (null) form.
      const scoped = ((await client.query(`select current_user_is_project_scoped() as s`)).rows[0] as { s: boolean }).s;
      if (scoped && !dto.projectId) {
        throw new BadRequestException('Select a project — a client submission must be filed against one of your projects');
      }

      if (dto.projectId) {
        // Under RLS a project-scoped user only sees projects they can access, so
        // an inaccessible projectId resolves to "not found" here.
        const ok = (await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length;
        if (!ok) throw new BadRequestException('projectId not found or not accessible in this organization');
      }

      const row = (
        await client.query(
          `insert into form_submissions (org_id, template_id, template_version, project_id, data, submitted_by)
             values (current_org_id(), $1, $2, $3, $4::jsonb, current_user_id())
           returning ${S_COLS}`,
          [templateId, tpl.version, dto.projectId ?? null, JSON.stringify(result.value)],
        )
      ).rows[0] as FormSubmission;
      await this.audit(client, 'form_submission.create', row.id);
      return row;
    });
  }

  private async nextSeq(client: PoolClient): Promise<number> {
    const m = Number(
      (
        (
          await client.query(
            `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m
               from form_templates where org_id = current_org_id()`,
          )
        ).rows[0] as { m: number }
      ).m,
    );
    return m + 1;
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'custom_form', $2)`,
      [action, resourceId],
    );
  }
}
