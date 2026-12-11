import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateRaBillDto, DecideDto, UpdateRaBillDto } from './dto/ra-bills.dto';
import { RaBillsService } from './ra-bills.service';

@Controller('ra-bills')
export class RaBillsController {
  constructor(private readonly raBills: RaBillsService) {}

  @Get()
  @RequirePermission('rabill:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.raBills.listRaBills(ctx, projectId) };
  }

  @Post('contracts/:contractId')
  @RequirePermission('rabill:create')
  async create(@CurrentContext() ctx: RequestContext, @Param('contractId') contractId: string, @Body() dto: CreateRaBillDto) {
    return { data: await this.raBills.createRaBill(ctx, contractId, dto) };
  }

  @Get('analytics')
  @RequirePermission('rabill:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.raBills.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('rabill:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.raBills.getRaBill(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('rabill:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateRaBillDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.raBills.updateRaBill(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/submit')
  @RequirePermission('rabill:create')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.raBills.submitRaBill(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/certify')
  @RequirePermission('rabill:certify')
  async certify(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.raBills.certifyRaBill(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/reject')
  @RequirePermission('rabill:certify')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.raBills.rejectRaBill(ctx, id, dto, Number(ifMatch)) };
  }
}
