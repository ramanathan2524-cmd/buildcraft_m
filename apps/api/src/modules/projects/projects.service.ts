import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { CreateProjectDto } from './dto/create-project.dto';

export interface Project {
  id: string;
  name: string;
  type: string;
  status: string;
  address: string | null;
  created_at: string;
}

const PROJECT_COLS = 'id, name, type, status, address, created_at';

@Injectable()
export class ProjectsService {
  constructor(private readonly db: DbService) {}

  /** Lists projects in the active org (RLS scopes rows to the tenant). */
  async list(ctx: { orgId: string | null; userId: string }): Promise<Project[]> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${PROJECT_COLS} from projects where deleted_at is null order by created_at desc`)
        .then((r) => r.rows as Project[]),
    );
  }

  /** Creates a project. org_id is forced to current_org_id() — never client-supplied. */
  async create(
    ctx: { orgId: string | null; userId: string },
    dto: CreateProjectDto,
  ): Promise<Project> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, async (client) => {
      const rows = await client
        .query(
          `insert into projects (org_id, name, type, address, created_by)
             values (current_org_id(), $1, coalesce($2,'residential'), $3, $4)
           returning ${PROJECT_COLS}`,
          [dto.name, dto.type ?? null, dto.address ?? null, ctx.userId],
        )
        .then((r) => r.rows as Project[]);
      const project = rows[0];
      // Audit the creation within the same transaction (append-only).
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), $1, 'project.create', 'project', $2, $3)`,
        [ctx.userId, project.id, JSON.stringify(project)],
      );
      return project;
    });
  }
}
