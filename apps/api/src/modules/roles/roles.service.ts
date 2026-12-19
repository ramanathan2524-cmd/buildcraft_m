import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { CreateRoleDto, UpdateRoleDto } from './dto/roles.dto';
import { ROLE_PRESETS, RolePreset, findPreset } from './roles.presets';

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface PermissionCatalogEntry {
  key: string;
  description: string | null;
  group: string;
}

export interface RoleDetail {
  id: string;
  key: string;
  name: string;
  is_system: boolean;
  permissions: string[];
  member_count: number;
}

export interface PresetInfo extends RolePreset {
  already_exists: boolean;
}

/** Derive a stable PascalCase role key from a display name. */
export function roleKeyFromName(name: string): string {
  const key = name
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return key || 'Role';
}

@Injectable()
export class RolesService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /** All roles usable in this org — global system roles + org-defined ones. */
  async list(ctx: Ctx): Promise<RoleDetail[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select r.id, r.key, r.name, r.is_system,
                  coalesce(array_agg(distinct p.key) filter (where p.key is not null), '{}') as permissions,
                  (select count(distinct mr.membership_id) from membership_roles mr where mr.role_id = r.id) as member_count
             from roles r
             left join role_permissions rp on rp.role_id = r.id
             left join permissions p on p.id = rp.permission_id
            where r.org_id = current_org_id() or r.org_id is null
            group by r.id, r.key, r.name, r.is_system
            order by r.is_system desc, r.name`,
        )
        .then((res) =>
          res.rows.map((row) => ({
            ...(row as Omit<RoleDetail, 'member_count'> & { member_count: string }),
            member_count: Number((row as { member_count: string }).member_count),
          })),
        ),
    );
  }

  /** The permission catalog, grouped by resource, for building role editors. */
  async catalog(ctx: Ctx): Promise<PermissionCatalogEntry[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select key, description from permissions order by key`).then((res) =>
        res.rows.map((r) => {
          const key = (r as { key: string }).key;
          return {
            key,
            description: (r as { description: string | null }).description,
            group: key.split(':')[0],
          };
        }),
      ),
    );
  }

  /** The architecture-firm presets, each flagged if already created in this org. */
  async listPresets(ctx: Ctx): Promise<PresetInfo[]> {
    const orgId = this.requireOrg(ctx);
    const existing = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select key from roles where org_id = current_org_id()`)
        .then((res) => new Set(res.rows.map((r) => (r as { key: string }).key))),
    );
    return ROLE_PRESETS.map((p) => ({ ...p, already_exists: existing.has(p.key) }));
  }

  async create(ctx: Ctx, dto: CreateRoleDto): Promise<RoleDetail> {
    const orgId = this.requireOrg(ctx);
    const key = roleKeyFromName(dto.name);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const permIds = await this.resolvePermissionIds(client, dto.permissionKeys);
      const roleId = await this.insertRole(client, key, dto.name.trim());
      await this.setRolePermissions(client, roleId, permIds);
      await this.audit(client, roleId, 'role.create');
      return this.one(client, roleId);
    });
  }

  async applyPreset(ctx: Ctx, presetKey: string): Promise<RoleDetail> {
    const orgId = this.requireOrg(ctx);
    const preset = findPreset(presetKey);
    if (!preset) throw new NotFoundException(`Unknown preset: ${presetKey}`);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const permIds = await this.resolvePermissionIds(client, preset.permissions);
      const roleId = await this.insertRole(client, preset.key, preset.name);
      await this.setRolePermissions(client, roleId, permIds);
      await this.audit(client, roleId, `role.preset.${preset.key}`);
      return this.one(client, roleId);
    });
  }

  /**
   * One-click: create the full recommended architecture-firm role structure.
   * Idempotent — presets already present in the org are skipped, not duplicated —
   * so it is safe to run again after adding a role or two manually. Runs in a
   * single transaction so the whole set lands together or not at all.
   */
  async applyStarterSet(ctx: Ctx): Promise<{ created: RoleDetail[]; skipped: { key: string; name: string }[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = new Set(
        (await client.query(`select key from roles where org_id = current_org_id()`)).rows.map(
          (r) => (r as { key: string }).key,
        ),
      );
      const created: RoleDetail[] = [];
      const skipped: { key: string; name: string }[] = [];
      for (const preset of ROLE_PRESETS) {
        if (existing.has(preset.key)) {
          skipped.push({ key: preset.key, name: preset.name });
          continue;
        }
        const permIds = await this.resolvePermissionIds(client, preset.permissions);
        const roleId = await this.insertRole(client, preset.key, preset.name);
        await this.setRolePermissions(client, roleId, permIds);
        await this.audit(client, roleId, `role.preset.${preset.key}`);
        created.push(await this.one(client, roleId));
      }
      return { created, skipped };
    });
  }

  async update(ctx: Ctx, id: string, dto: UpdateRoleDto): Promise<RoleDetail> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.loadCustomRole(client, id);
      if (dto.name !== undefined) {
        await client.query(`update roles set name = $2 where id = $1 and org_id = current_org_id()`, [
          id,
          dto.name.trim(),
        ]);
      }
      if (dto.permissionKeys !== undefined) {
        const permIds = await this.resolvePermissionIds(client, dto.permissionKeys);
        await this.setRolePermissions(client, id, permIds);
      }
      await this.audit(client, id, 'role.update');
      return this.one(client, id);
    });
  }

  async remove(ctx: Ctx, id: string): Promise<{ id: string }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.loadCustomRole(client, id);
      const inUse = Number(
        (await client.query(`select count(*) as c from membership_roles where role_id = $1`, [id])).rows[0].c,
      );
      if (inUse > 0) {
        throw new ConflictException(
          `This role is assigned to ${inUse} member(s). Reassign them before deleting it.`,
        );
      }
      // role_permissions rows cascade with the role (FK on delete cascade).
      await client.query(`delete from roles where id = $1 and org_id = current_org_id()`, [id]);
      await this.audit(client, id, 'role.delete');
      return { id };
    });
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** Load a role and assert it is an editable custom role of this org (not system). */
  private async loadCustomRole(client: PoolClient, id: string): Promise<void> {
    const row = (
      await client.query(`select is_system from roles where id = $1 and org_id = current_org_id()`, [id])
    ).rows[0] as { is_system: boolean } | undefined;
    // A system role (org_id null) is not visible to this org-scoped query, and
    // RLS would block mutating it anyway — surface a clear error either way.
    if (!row) throw new NotFoundException('Custom role not found in this organization');
    if (row.is_system) throw new ForbiddenException('Built-in roles cannot be edited');
  }

  private async resolvePermissionIds(client: PoolClient, keys: string[]): Promise<string[]> {
    const unique = [...new Set(keys)];
    if (unique.length === 0) throw new BadRequestException('A role needs at least one permission');
    const rows = (
      await client.query(`select id, key from permissions where key = any($1::text[])`, [unique])
    ).rows as { id: string; key: string }[];
    if (rows.length !== unique.length) {
      const found = new Set(rows.map((r) => r.key));
      const missing = unique.filter((k) => !found.has(k));
      throw new BadRequestException(`Unknown permission(s): ${missing.join(', ')}`);
    }
    return rows.map((r) => r.id);
  }

  private async insertRole(client: PoolClient, key: string, name: string): Promise<string> {
    try {
      const row = (
        await client.query(
          `insert into roles (org_id, key, name, is_system)
             values (current_org_id(), $1, $2, false) returning id`,
          [key, name],
        )
      ).rows[0] as { id: string };
      return row.id;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(`A role named "${name}" (key ${key}) already exists`);
      }
      throw err;
    }
  }

  private async setRolePermissions(client: PoolClient, roleId: string, permIds: string[]): Promise<void> {
    await client.query(`delete from role_permissions where role_id = $1`, [roleId]);
    if (permIds.length > 0) {
      await client.query(
        `insert into role_permissions (role_id, permission_id)
           select $1, unnest($2::uuid[]) on conflict do nothing`,
        [roleId, permIds],
      );
    }
  }

  private async audit(client: PoolClient, roleId: string, action: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $2, 'role', $1)`,
      [roleId, action],
    );
  }

  private async one(client: PoolClient, id: string): Promise<RoleDetail> {
    const row = (
      await client.query(
        `select r.id, r.key, r.name, r.is_system,
                coalesce(array_agg(distinct p.key) filter (where p.key is not null), '{}') as permissions,
                (select count(distinct mr.membership_id) from membership_roles mr where mr.role_id = r.id) as member_count
           from roles r
           left join role_permissions rp on rp.role_id = r.id
           left join permissions p on p.id = rp.permission_id
          where r.id = $1 and (r.org_id = current_org_id() or r.org_id is null)
          group by r.id, r.key, r.name, r.is_system`,
        [id],
      )
    ).rows[0] as (Omit<RoleDetail, 'member_count'> & { member_count: string }) | undefined;
    if (!row) throw new NotFoundException('Role not found');
    return { ...row, member_count: Number(row.member_count) };
  }
}
