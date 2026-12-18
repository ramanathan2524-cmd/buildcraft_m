import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { OnboardingService } from './onboarding.service';

/**
 * Restricted onboarding surface for authenticated users — works WITHOUT an active
 * org (no @RequirePermission, no X-Org-Id needed). A verified user with no
 * membership can only see/accept invitations addressed to their email (§15.1).
 */
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  async status(@CurrentContext() ctx: RequestContext) {
    const [memberships, invitations] = await Promise.all([
      this.onboarding.memberships(ctx.userId),
      this.onboarding.myInvitations(ctx.email ?? ''),
    ]);
    return {
      data: {
        userId: ctx.userId,
        email: ctx.email ?? null,
        needsOnboarding: memberships.length === 0,
        memberships,
        invitations,
      },
    };
  }

  @Post('accept')
  async accept(@CurrentContext() ctx: RequestContext, @Body() dto: AcceptInvitationDto) {
    return {
      data: await this.onboarding.accept({ userId: ctx.userId, email: ctx.email }, dto.token),
    };
  }

  /**
   * Self-service signup: the authenticated user creates a new organization,
   * becomes its OrganizationOwner and the org is provisioned with a subscription.
   * No active org / permission required — this is how the first org is made.
   */
  @Post('organizations')
  async createOrganization(@CurrentContext() ctx: RequestContext, @Body() dto: CreateOrganizationDto) {
    return {
      data: await this.onboarding.createOrganization(
        { userId: ctx.userId, email: ctx.email },
        { name: dto.name, slug: dto.slug, plan: dto.plan },
      ),
    };
  }
}
