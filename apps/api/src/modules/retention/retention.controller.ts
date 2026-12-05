import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { UpdateRetentionSettingsDto } from './dto/retention.dto';
import { RetentionService } from './retention.service';

@Controller('retention')
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  /** The org's effective retention horizons (stored row or code defaults). */
  @Get('settings')
  @RequirePermission('retention:run')
  async getSettings(@CurrentContext() ctx: RequestContext) {
    return { data: await this.retention.getSettings(ctx) };
  }

  /** Set one or more retention horizons for the org. */
  @Put('settings')
  @RequirePermission('retention:run')
  async updateSettings(@CurrentContext() ctx: RequestContext, @Body() dto: UpdateRetentionSettingsDto) {
    return { data: await this.retention.updateSettings(ctx, dto) };
  }

  /** Prune the org's expired operational data now (also runs on the jobs cadence). */
  @Post('run')
  @RequirePermission('retention:run')
  async run(@CurrentContext() ctx: RequestContext) {
    return { data: await this.retention.run(ctx) };
  }
}
