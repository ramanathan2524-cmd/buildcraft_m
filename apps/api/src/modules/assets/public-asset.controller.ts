import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { AssetsService } from './assets.service';

/**
 * Unauthenticated QR scan endpoint. @Public() (skips the auth/tenant/permission
 * chain) with no @RequirePermission — the opaque QR token is the only
 * credential. The service resolves it (SECURITY DEFINER) and returns a safe,
 * read-only projection, so a token reveals exactly one asset's status page.
 */
@Controller('public/assets')
export class PublicAssetController {
  constructor(private readonly assets: AssetsService) {}

  @Public()
  @Get(':token')
  async scan(@Param('token') token: string) {
    return { data: await this.assets.publicScan(token) };
  }
}
