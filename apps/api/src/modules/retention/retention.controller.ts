import { Controller, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { RetentionService } from './retention.service';

@Controller('retention')
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  /** Prune the org's expired operational data now (also runs on the jobs cadence). */
  @Post('run')
  @RequirePermission('retention:run')
  async run(@CurrentContext() ctx: RequestContext) {
    return { data: await this.retention.run(ctx) };
  }
}
