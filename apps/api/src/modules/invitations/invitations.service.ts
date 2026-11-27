import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DbService } from '../../db/db.service';
import { CreateInvitationDto } from './dto/create-invitation.dto';

export interface Invitation {
  id: string;
  email: string;
  role_key: string;
  project_id: string | null;
  status: string;
  created_at: string;
  expires_at: string;
  token?: string; // only returned to the inviter on creation
}

const COLS = 'id, email, role_key, project_id, status, created_at, expires_at';

@Injectable()
export class InvitationsService {
  constructor(private readonly db: DbService) {}

  async create(
    ctx: { orgId: string | null; userId: string },
    dto: CreateInvitationDto,
  ): Promise<Invitation> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    const token = randomBytes(24).toString('base64url');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `insert into invitations (org_id, email, role_key, project_id, token, invited_by)
             values (current_org_id(), $1, $2, $3, $4, $5)
           returning ${COLS}, token`,
          [dto.email.toLowerCase(), dto.roleKey, dto.projectId ?? null, token, ctx.userId],
        )
      ).rows as Invitation[];
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), $1, 'invitation.create', 'invitation', $2)`,
        [ctx.userId, rows[0].id],
      );
      return rows[0];
    });
  }

  async list(ctx: { orgId: string | null; userId: string }): Promise<Invitation[]> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${COLS} from invitations order by created_at desc`)
        .then((r) => r.rows as Invitation[]),
    );
  }

  async revoke(ctx: { orgId: string | null; userId: string }, id: string): Promise<Invitation> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `update invitations set status = 'revoked'
             where id = $1 and status = 'pending'
           returning ${COLS}`,
          [id],
        )
      ).rows as Invitation[];
      if (rows.length === 0) throw new NotFoundException('Pending invitation not found');
      return rows[0];
    });
  }
}
