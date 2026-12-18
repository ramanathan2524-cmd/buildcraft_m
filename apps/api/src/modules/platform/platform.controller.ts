import { Controller, Get, Headers, Query } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { assertPlatformKey } from '../../common/platform/platform-key';
import { PlatformService } from './platform.service';

/**
 * Cross-tenant operator console (read). Not part of any tenant: every route is
 * @Public() with no org/user session, authorized ONLY by the platform key in
 * `x-platform-key` (constant-time, fails closed). This is for running the SaaS
 * (plan mix, lifecycle states, purge queue, MRR) — never for an org user.
 */
@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Public()
  @Get('overview')
  async overview(@Headers('x-platform-key') key: string | undefined) {
    assertPlatformKey(key);
    return { data: await this.platform.overview() };
  }

  @Public()
  @Get('organizations')
  async organizations(
    @Headers('x-platform-key') key: string | undefined,
    @Query('limit') limit?: string,
  ) {
    assertPlatformKey(key);
    const n = limit ? Number(limit) : 200;
    return { data: await this.platform.organizations(Number.isFinite(n) ? n : 200) };
  }
}
