import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { PublicSignoffDto } from './dto/handover.dto';
import { HandoverService } from './handover.service';

/**
 * Unauthenticated endpoints for an external client holding a share link. Every
 * route is @Public() (skips the auth/tenant/permission chain) and carries no
 * @RequirePermission — the opaque token is the only credential. The service
 * resolves the token (SECURITY DEFINER) and operates with org context only, so
 * a token reveals exactly one package and nothing else.
 */
@Controller('public/handover')
export class PublicHandoverController {
  constructor(private readonly handover: HandoverService) {}

  @Public()
  @Get(':token')
  async view(@Param('token') token: string) {
    return { data: await this.handover.publicView(token) };
  }

  @Public()
  @Post(':token/accept')
  async accept(@Param('token') token: string, @Body() dto: PublicSignoffDto) {
    return { data: await this.handover.publicSignoff(token, 'accept', dto) };
  }

  @Public()
  @Post(':token/reject')
  async reject(@Param('token') token: string, @Body() dto: PublicSignoffDto) {
    return { data: await this.handover.publicSignoff(token, 'reject', dto) };
  }
}
