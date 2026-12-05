import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import { CreateApiKeyDto } from './dto/api-keys.dto';
import { generateApiKey, hashToken, scopeError, type ApiKeyRow } from './api-keys.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

/** What the auth guard needs to build a request context from a presented key. */
export interface ResolvedApiKey {
  id: string;
  orgId: string;
  userId: string; // the key's creator — the identity it acts as
  scopes: string[];
}

const LIST_COLS = `id, name, prefix, scopes, last_used_at, expires_at, revoked_at, created_at`;

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Resolve a presented raw secret to its org, creator and scopes WITHOUT a
   * tenant context (the caller has none yet). Goes through the SECURITY DEFINER
   * resolver, which returns a row only while the key is live. Best-effort stamps
   * last_used_at. Returns null when the token matches no live key.
   */
  async resolve(rawToken: string): Promise<ResolvedApiKey | null> {
    const rows = await this.db.query<{
      id: string;
      org_id: string;
      created_by: string | null;
      scopes: string[];
    }>('select id, org_id, created_by, scopes from resolve_api_key($1)', [hashToken(rawToken)]);
    const row = rows[0];
    if (!row || !row.created_by) return null;
    // Throttled recency stamp; never block auth on it.
    await this.db.query('select touch_api_key($1)', [row.id]).catch(() => undefined);
    return { id: row.id, orgId: row.org_id, userId: row.created_by, scopes: row.scopes ?? [] };
  }

  async list(ctx: Ctx): Promise<ApiKeyRow[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${LIST_COLS} from api_keys order by created_at desc`)
        .then((r) => r.rows as ApiKeyRow[]),
    );
  }

  /**
   * Mint a key. The scopes must be a subset of the creator's own effective
   * permissions (no privilege escalation) and may not include key-management
   * scopes. Returns the row plus the raw secret, which is shown exactly once.
   */
  async create(ctx: Ctx, dto: CreateApiKeyDto): Promise<ApiKeyRow & { secret: string }> {
    const orgId = this.requireOrg(ctx);

    const available = await this.permissions.effectivePermissions({ orgId, userId: ctx.userId });
    const err = scopeError(dto.scopes, available);
    if (err) throw new BadRequestException(err);

    if (dto.expiresAt && new Date(dto.expiresAt).getTime() <= Date.now()) {
      throw new BadRequestException('expiresAt must be in the future');
    }

    const gen = generateApiKey();
    const row = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const inserted = (
        await client.query(
          `insert into api_keys (org_id, name, prefix, token_hash, scopes, expires_at, created_by)
             values (current_org_id(), $1, $2, $3, $4, $5, current_user_id())
           returning ${LIST_COLS}`,
          [dto.name, gen.prefix, gen.hash, dto.scopes, dto.expiresAt ?? null],
        )
      ).rows[0] as ApiKeyRow;
      await this.audit(client, 'apikey.create', inserted.id);
      return inserted;
    });
    return { ...row, secret: gen.raw };
  }

  async revoke(ctx: Ctx, id: string): Promise<ApiKeyRow> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = (
        await client.query(`select id, revoked_at from api_keys where id = $1 for update`, [id])
      ).rows[0] as { id: string; revoked_at: string | null } | undefined;
      if (!existing) throw new NotFoundException('API key not found');
      if (existing.revoked_at) throw new ConflictException('API key already revoked');
      const row = (
        await client.query(
          `update api_keys set revoked_at = now(), revoked_by = current_user_id()
             where id = $1 returning ${LIST_COLS}`,
          [id],
        )
      ).rows[0] as ApiKeyRow;
      await this.audit(client, 'apikey.revoke', row.id);
      return row;
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'api_key', $2)`,
      [action, resourceId],
    );
  }
}
