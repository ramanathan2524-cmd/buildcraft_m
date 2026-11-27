import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DbService } from '../../db/db.service';

export interface PendingInvitation {
  id: string;
  org_id: string;
  role_key: string;
  project_id: string | null;
  created_at: string;
  expires_at: string;
}

interface InviteRow {
  id: string;
  org_id: string;
  email: string;
  role_key: string;
  project_id: string | null;
  status: string;
  expires_at: string;
}

@Injectable()
export class OnboardingService {
  constructor(private readonly db: DbService) {}

  /** Active memberships the user already has (empty => needs onboarding). */
  async memberships(userId: string): Promise<{ org_id: string; primary_role: string }[]> {
    return this.db.withUser(userId, (client) =>
      client
        .query(
          `select org_id, primary_role from memberships
             where user_id = $1 and status = 'active' order by created_at`,
          [userId],
        )
        .then((r) => r.rows as { org_id: string; primary_role: string }[]),
    );
  }

  /** Pending invitations addressed to the user's verified email. */
  async myInvitations(email: string): Promise<PendingInvitation[]> {
    if (!email) return [];
    return this.db.withSettings({ 'app.invite_email': email.toLowerCase() }, (client) =>
      client
        .query(
          `select id, org_id, role_key, project_id, created_at, expires_at
             from invitations
            where status = 'pending' and expires_at > now()`,
        )
        .then((r) => r.rows as PendingInvitation[]),
    );
  }

  /**
   * Accept an invitation by token. Binds acceptance to the authenticated user +
   * their verified email. Creates (idempotently) the user profile, membership,
   * role assignment, and optional project membership, then marks the invite
   * accepted — all in one transaction, all passing RLS.
   */
  async accept(
    user: { userId: string; email?: string },
    token: string,
  ): Promise<{ orgId: string; roleKey: string }> {
    if (!user.email) throw new BadRequestException('Verified email is required to onboard');
    if (!token) throw new BadRequestException('token is required');
    const email = user.email.toLowerCase();

    return this.db.withSettings(
      { 'app.current_user': user.userId, 'app.invite_token': token, 'app.invite_email': email },
      async (client) => {
        const inv = (
          await client.query(
            `select id, org_id, email, role_key, project_id, status, expires_at
               from invitations where token = $1`,
            [token],
          )
        ).rows[0] as InviteRow | undefined;

        if (!inv) throw new NotFoundException('Invitation not found');
        if (inv.status !== 'pending') throw new BadRequestException('Invitation is not pending');
        if (new Date(inv.expires_at) <= new Date())
          throw new BadRequestException('Invitation has expired');
        // Token must match the invitee's verified email (defense against leaked tokens).
        if (inv.email.toLowerCase() !== email)
          throw new ForbiddenException('Invitation is addressed to a different email');

        // From here, writes happen in the invite's org.
        await client.query('select set_config($1, $2, true)', ['app.current_org', inv.org_id]);

        await client.query(
          `insert into app_users (id, email) values ($1, $2)
             on conflict (id) do update set email = excluded.email`,
          [user.userId, email],
        );

        await client.query(
          `insert into memberships (org_id, user_id, primary_role)
             values (current_org_id(), $1, $2)
             on conflict (org_id, user_id) do nothing`,
          [user.userId, inv.role_key],
        );

        const membershipId = (
          await client.query(
            `select id from memberships where org_id = current_org_id() and user_id = $1`,
            [user.userId],
          )
        ).rows[0]?.id as string | undefined;

        const roleId = (
          await client.query(
            `select id from roles where key = $1 and (org_id = current_org_id() or org_id is null)
             order by (org_id is null) limit 1`,
            [inv.role_key],
          )
        ).rows[0]?.id as string | undefined;

        if (membershipId && roleId) {
          await client.query(
            `insert into membership_roles (membership_id, role_id) values ($1, $2)
               on conflict do nothing`,
            [membershipId, roleId],
          );
        }

        if (inv.project_id) {
          await client.query(
            `insert into project_members (org_id, project_id, user_id, project_role)
               values (current_org_id(), $1, $2, $3)
               on conflict (project_id, user_id) do nothing`,
            [inv.project_id, user.userId, inv.role_key],
          );
        }

        await client.query(
          `update invitations set status = 'accepted', accepted_by = $1, accepted_at = now()
             where id = $2`,
          [user.userId, inv.id],
        );

        await client.query(
          `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
             values (current_org_id(), $1, 'invitation.accept', 'invitation', $2)`,
          [user.userId, inv.id],
        );

        return { orgId: inv.org_id, roleKey: inv.role_key };
      },
    );
  }
}
