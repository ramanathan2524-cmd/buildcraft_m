import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';

export interface Ctx { orgId: string | null; userId: string }

export function tenantOf(ctx: Ctx): { orgId: string; userId: string } {
  if (!ctx.orgId) throw new ForbiddenException('No active organization');
  return { orgId: ctx.orgId, userId: ctx.userId };
}

export async function requireMember(client: PoolClient, projectId: string): Promise<void> {
  const member = await client.query(
    `select 1 from project_members where project_id = $1 and user_id = current_user_id() and status = 'active' limit 1`, [projectId]);
  if (!member.rows.length) throw new ForbiddenException('Not a member of this project');
}

export function writeAudit(client: PoolClient, action: string, type: string, id: string, after: unknown = null) {
  return client.query(
    `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after) values (current_org_id(), current_user_id(), $1, $2, $3, $4)`,
    [action, type, id, after === null ? null : JSON.stringify(after)]);
}

/** The If-Match header as a version number. */
export function versionOf(ifMatch?: string): number {
  const v = Number(ifMatch);
  if (!ifMatch || !Number.isInteger(v)) throw new BadRequestException('If-Match version is required');
  return v;
}

export function requireUpdated(rowCount: number | null): void {
  if (!rowCount) throw new ConflictException('Someone else changed this. Reload the page and try again.');
}

export function requireRealDay(day: string): void {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) throw new BadRequestException(`${day} is not a real date`);
}
