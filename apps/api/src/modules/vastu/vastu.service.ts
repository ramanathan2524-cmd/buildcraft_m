import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { requireMember, requireUpdated, tenantOf, writeAudit, type Ctx } from '../../common/db/tenant-helpers';
import { DbService } from '../../db/db.service';
import type { CreateVastuDto, SaveVastuDto } from './vastu.dto';
import { checkRooms, type Direction, type Finding, type Frame, type Room } from './vastu.util';

export interface VastuReview {
  id: string; project_id: string; drawing_id: string | null; name: string; top_direction: Direction | null;
  frame: Frame; rooms: Room[]; questions: { text: string; answer?: string; decision: string }[];
  version: number; updated_at: string; findings: Finding[] | null;
}
const COLS = 'id, project_id, drawing_id, name, top_direction, frame, rooms, questions, version, updated_at';

@Injectable()
export class VastuService {
  constructor(private readonly db: DbService) {}

  private async all(client: PoolClient, projectId: string): Promise<VastuReview[]> {
    const rows = (await client.query(`select ${COLS} from vastu_reviews where project_id = $1 order by created_at desc limit 200`, [projectId])).rows as VastuReview[];
    return rows.map((r) => ({ ...r, findings: checkRooms(r.rooms, r.frame, r.top_direction) }));
  }

  list(ctx: Ctx, projectId: string) {
    return this.db.withTenant(tenantOf(ctx), (client) => this.all(client, projectId));
  }

  private values(dto: SaveVastuDto) {
    return [dto.name, dto.drawingId ?? null, dto.topDirection ?? null, JSON.stringify(dto.frame), JSON.stringify(dto.rooms), JSON.stringify(dto.questions)];
  }

  private async checkDrawing(client: PoolClient, projectId: string, drawingId?: string | null) {
    if (!drawingId) return;
    if (!(await client.query('select 1 from drawings where id = $1 and project_id = $2', [drawingId, projectId])).rows.length) throw new NotFoundException('Drawing not found in this project');
  }

  async create(ctx: Ctx, dto: CreateVastuDto) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      await requireMember(client, dto.projectId);
      await this.checkDrawing(client, dto.projectId, dto.drawingId);
      const { id } = (await client.query(
        `insert into vastu_reviews (org_id, project_id, name, drawing_id, top_direction, frame, rooms, questions, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id()) returning id`, [dto.projectId, ...this.values(dto)])).rows[0] as { id: string };
      await writeAudit(client, 'vastu.created', 'vastu_review', id, { name: dto.name });
      return { id, reviews: await this.all(client, dto.projectId) };
    });
  }

  private async projectOf(client: PoolClient, id: string): Promise<string> {
    const row = (await client.query('select project_id from vastu_reviews where id = $1', [id])).rows[0] as { project_id: string } | undefined;
    if (!row) throw new NotFoundException('Review not found');
    await requireMember(client, row.project_id);
    return row.project_id;
  }

  async save(ctx: Ctx, id: string, dto: SaveVastuDto, version: number) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const projectId = await this.projectOf(client, id);
      await this.checkDrawing(client, projectId, dto.drawingId);
      const res = await client.query(
        `update vastu_reviews set name = $3, drawing_id = $4, top_direction = $5, frame = $6, rooms = $7, questions = $8, version = version + 1
          where id = $1 and version = $2`, [id, version, ...this.values(dto)]);
      requireUpdated(res.rowCount);
      return { id, reviews: await this.all(client, projectId) };
    });
  }

  async remove(ctx: Ctx, id: string) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const projectId = await this.projectOf(client, id);
      await client.query('delete from vastu_reviews where id = $1', [id]);
      await writeAudit(client, 'vastu.deleted', 'vastu_review', id);
      return this.all(client, projectId);
    });
  }
}
