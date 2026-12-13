import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ConvertProposalDto, CreateProposalDto, DecideProposalDto, ReplaceItemsDto, UpdateProposalDto } from './dto/proposals.dto';
import { ProposalsService } from './proposals.service';

@Controller('proposals')
export class ProposalsController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get()
  @RequirePermission('proposal:read')
  async list(
    @CurrentContext() ctx: RequestContext,
    @Query('status') status?: string,
    @Query('leadId') leadId?: string,
  ) {
    return { data: await this.proposals.list(ctx, { status, leadId }) };
  }

  @Post()
  @RequirePermission('proposal:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateProposalDto) {
    return { data: await this.proposals.create(ctx, dto) };
  }

  @Get('analytics')
  @RequirePermission('proposal:read')
  async analytics(@CurrentContext() ctx: RequestContext) {
    return { data: await this.proposals.analytics(ctx) };
  }

  @Get(':id')
  @RequirePermission('proposal:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.proposals.get(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('proposal:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateProposalDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.proposals.update(ctx, id, dto, Number(ifMatch)) };
  }

  @Put(':id/items')
  @RequirePermission('proposal:manage')
  async replaceItems(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: ReplaceItemsDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.proposals.replaceItems(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/send')
  @RequirePermission('proposal:manage')
  async send(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.proposals.send(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/revise')
  @RequirePermission('proposal:manage')
  async revise(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.proposals.revise(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/decide')
  @RequirePermission('proposal:manage')
  async decide(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideProposalDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.proposals.decide(ctx, id, dto, Number(ifMatch)) };
  }

  // Convert an accepted proposal to a project estimate. estimate:create is
  // additionally enforced in the service (segregated — see convert()).
  @Post(':id/convert')
  @RequirePermission('proposal:manage')
  async convert(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: ConvertProposalDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.proposals.convert(ctx, id, dto, Number(ifMatch)) };
  }

  // Mint a login-free client link for a sent proposal (raw token returned once).
  @Post(':id/share')
  @RequirePermission('proposal:manage')
  async share(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.proposals.createShareLink(ctx, id) };
  }

  @Delete(':id/share')
  @RequirePermission('proposal:manage')
  async revokeShare(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    await this.proposals.revokeShareLink(ctx, id);
    return { data: { revoked: true as const } };
  }
}
