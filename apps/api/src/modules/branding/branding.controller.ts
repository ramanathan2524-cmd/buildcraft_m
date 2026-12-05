import { Body, Controller, Get, Put } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { BrandingService } from './branding.service';
import { UpdateBrandingDto } from './dto/branding.dto';

@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  /** The org's branding (stored values + the effective colour/foreground). */
  @Get()
  @RequirePermission('branding:read')
  async get(@CurrentContext() ctx: RequestContext) {
    return { data: await this.branding.get(ctx) };
  }

  /** Set one or more branding fields (empty string clears a field). */
  @Put()
  @RequirePermission('branding:manage')
  async update(@CurrentContext() ctx: RequestContext, @Body() dto: UpdateBrandingDto) {
    return { data: await this.branding.update(ctx, dto) };
  }
}
