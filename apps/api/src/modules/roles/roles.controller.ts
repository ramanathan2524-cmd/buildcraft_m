import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateRoleDto, UpdateRoleDto } from './dto/roles.dto';
import { RolesService } from './roles.service';

/**
 * Custom role administration for the active organization. Every operation needs
 * `membership:administer`. Built-in (system) roles are read-only and cannot be
 * edited or deleted — the database RLS enforces this independently of the code.
 */
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermission('membership:administer')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.roles.list(ctx) };
  }

  /** The permission catalog (grouped by resource) for building a role editor. */
  @Get('catalog')
  @RequirePermission('membership:administer')
  async catalog(@CurrentContext() ctx: RequestContext) {
    return { data: await this.roles.catalog(ctx) };
  }

  /** Architecture-firm role presets, each flagged if already created here. */
  @Get('presets')
  @RequirePermission('membership:administer')
  async presets(@CurrentContext() ctx: RequestContext) {
    return { data: await this.roles.listPresets(ctx) };
  }

  @Post()
  @RequirePermission('membership:administer')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateRoleDto) {
    return { data: await this.roles.create(ctx, dto) };
  }

  /** One-click: create the full recommended architecture-firm role set (idempotent). */
  @Post('starter-set')
  @RequirePermission('membership:administer')
  async applyStarterSet(@CurrentContext() ctx: RequestContext) {
    return { data: await this.roles.applyStarterSet(ctx) };
  }

  /** Create a role from a named preset in one step. */
  @Post('presets/:presetKey')
  @RequirePermission('membership:administer')
  async applyPreset(@CurrentContext() ctx: RequestContext, @Param('presetKey') presetKey: string) {
    return { data: await this.roles.applyPreset(ctx, presetKey) };
  }

  @Patch(':id')
  @RequirePermission('membership:administer')
  async update(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return { data: await this.roles.update(ctx, id, dto) };
  }

  @Delete(':id')
  @RequirePermission('membership:administer')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.roles.remove(ctx, id) };
  }
}
