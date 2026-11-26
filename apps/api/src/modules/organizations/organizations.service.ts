import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  primary_role: string;
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly db: DbService) {}

  /** Orgs the user is an ACTIVE member of. Uses self-visible memberships (RLS). */
  async listForUser(userId: string): Promise<OrgSummary[]> {
    return this.db.withUser(userId, (client) =>
      client
        .query(
          `select o.id, o.name, o.slug, m.primary_role
             from memberships m
             join organizations o on o.id = m.org_id
            where m.user_id = $1 and m.status = 'active'
            order by o.name`,
          [userId],
        )
        .then((r) => r.rows as OrgSummary[]),
    );
  }

  /** Reads one org within tenant context (RLS enforces scope). */
  async getActive(orgId: string | null, userId: string): Promise<OrgSummary> {
    if (!orgId) throw new ForbiddenException('No active organization selected');
    const rows = await this.db.withTenant({ orgId, userId }, (client) =>
      client
        .query(
          `select o.id, o.name, o.slug,
                  coalesce(m.primary_role, 'member') as primary_role
             from organizations o
             left join memberships m
               on m.org_id = o.id and m.user_id = $1
            where o.id = current_org_id()`,
          [userId],
        )
        .then((r) => r.rows as OrgSummary[]),
    );
    if (rows.length === 0) throw new ForbiddenException('Organization not accessible');
    return rows[0];
  }
}
