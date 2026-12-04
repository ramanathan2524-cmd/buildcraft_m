import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ListSyncOperationsDto, ReconcileDto } from './dto/sync.dto';
import { SyncService } from './sync.service';

/**
 * Offline-sync reconciliation for the mobile app. These endpoints read the
 * caller's OWN queued operations (scoped by current_user_id() + tenant RLS), so
 * they need no resource permission — authentication and org membership (enforced
 * by the auth → tenant guard chain) are sufficient. Mutations themselves are
 * still replayed against their own modules with an Idempotency-Key.
 */
@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('reconcile')
  async reconcile(@CurrentContext() ctx: RequestContext, @Body() dto: ReconcileDto) {
    return { data: await this.sync.reconcile(ctx, dto.clientOpIds) };
  }

  @Get('operations')
  async operations(@CurrentContext() ctx: RequestContext, @Query() query: ListSyncOperationsDto) {
    return { data: await this.sync.listOperations(ctx, query) };
  }
}
