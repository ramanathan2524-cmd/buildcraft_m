import { Controller, ForbiddenException, Headers, Post } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Public } from '../../common/decorators/public.decorator';
import { AccountService } from './account.service';

/**
 * Cross-tenant platform operations. Account purge spans tenants (and deletes
 * the org row, which the per-org scheduled-jobs runner cannot do — its own
 * bookkeeping assumes the tenant survives the job), so it is driven here rather
 * than through /scheduled-jobs/tick.
 *
 * This route is @Public() (no org/user session) and authorized ONLY by a shared
 * platform key in `x-platform-key`, compared in constant time. It fails CLOSED:
 * if PLATFORM_ADMIN_KEY is unset the endpoint is unusable. A scheduled platform
 * cron calls it on a cadence (see docs/DEPLOYMENT.md).
 */
@Controller('platform/account-purge')
export class PlatformPurgeController {
  constructor(private readonly account: AccountService) {}

  private authorize(provided: string | undefined): void {
    const expected = process.env.PLATFORM_ADMIN_KEY;
    if (!expected || !provided) throw new ForbiddenException('Platform key required');
    // Hash both sides to a fixed width so the compare is constant-time and
    // length-independent.
    const a = createHash('sha256').update(expected).digest();
    const b = createHash('sha256').update(provided).digest();
    if (!timingSafeEqual(a, b)) throw new ForbiddenException('Invalid platform key');
  }

  @Public()
  @Post('tick')
  async tick(@Headers('x-platform-key') key: string | undefined) {
    this.authorize(key);
    return { data: await this.account.purgeEligible() };
  }
}
