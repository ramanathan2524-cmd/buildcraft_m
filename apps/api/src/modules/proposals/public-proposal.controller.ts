import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { PublicDecideProposalDto } from './dto/proposals.dto';
import { ProposalsService } from './proposals.service';

/**
 * Unauthenticated client-portal endpoints for a prospect holding a share link.
 * Every route is @Public() (skips the auth/tenant/permission chain) with no
 * @RequirePermission — the opaque token is the only credential. The service
 * resolves it (SECURITY DEFINER) and operates with org context only, returning
 * a safe, whitelisted projection, so a token reveals exactly one proposal.
 */
@Controller('public/proposals')
export class PublicProposalController {
  constructor(private readonly proposals: ProposalsService) {}

  @Public()
  @Get(':token')
  async view(@Param('token') token: string) {
    return { data: await this.proposals.publicView(token) };
  }

  @Public()
  @Post(':token/decide')
  async decide(@Param('token') token: string, @Body() dto: PublicDecideProposalDto) {
    return { data: await this.proposals.publicDecide(token, dto) };
  }
}
