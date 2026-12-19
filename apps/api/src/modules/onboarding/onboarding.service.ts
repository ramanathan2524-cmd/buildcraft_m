import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DbService } from '../../db/db.service';

/** Derive a URL-safe slug from free text; empty input falls back to `org`. */
export function slugify(input: string): string {
  const s = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s.length >= 2 ? s : 'org';
}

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
          `insert into memberships (org_id, user_id, primary_role, project_scoped)
             values (current_org_id(), $1, $2, $2 = 'Client')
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

  /**
   * Self-service signup: create a new organization owned by the authenticated
   * user and provision it with a subscription. Delegates the whole bootstrap to
   * the SECURITY DEFINER `provision_organization` (the runtime role cannot insert
   * a tenant directly). The slug is derived from the name when not supplied, and
   * a slug collision is retried with a short random suffix.
   */
  async createOrganization(
    user: { userId: string; email?: string },
    input: { name: string; slug?: string; plan?: string },
  ): Promise<{ orgId: string; slug: string; plan: string }> {
    const plan = input.plan ?? 'free';
    const base = input.slug ? slugify(input.slug) : slugify(input.name);

    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`.slice(0, 60);
      try {
        const rows = await this.db.query<{ org_id: string }>(
          'select provision_organization($1, $2, $3, $4, $5) as org_id',
          [user.userId, user.email ?? null, input.name, slug, plan],
        );
        return { orgId: rows[0].org_id, slug, plan };
      } catch (e) {
        const code = (e as { code?: string }).code;
        // 23505 = unique_violation (slug taken): retry with a suffix unless the
        // caller pinned an explicit slug (then surface the conflict).
        if (code === '23505' && !input.slug && attempt < 4) continue;
        if (code === '23505') throw new ConflictException(`The slug "${slug}" is already taken`);
        if (code === '22023') throw new BadRequestException('Invalid organization name or slug');
        if (code === '23503') throw new BadRequestException(`Unknown plan: ${plan}`);
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a unique organization slug — try a different name');
  }
}
