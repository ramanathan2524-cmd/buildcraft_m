import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ContractsService } from './contracts.service';
import {
  CreateChangeOrderDto,
  CreateContractDto,
  DecideDto,
  UpdateChangeOrderDto,
  UpdateContractDto,
} from './dto/contracts.dto';

@Controller('contracts')
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get()
  @RequirePermission('contract:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.contracts.listContracts(ctx, projectId) };
  }

  @Post()
  @RequirePermission('contract:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateContractDto) {
    return { data: await this.contracts.createContract(ctx, dto) };
  }

  @Get('analytics')
  @RequirePermission('contract:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.contracts.analytics(ctx, projectId) };
  }

  @Get(':id')
  @RequirePermission('contract:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.contracts.getContract(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('contract:create')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateContractDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.contracts.updateContract(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/activate')
  @RequirePermission('contract:approve')
  async activate(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.contracts.activateContract(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/close')
  @RequirePermission('contract:approve')
  async close(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.contracts.closeContract(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/cancel')
  @RequirePermission('contract:approve')
  async cancel(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.contracts.cancelContract(ctx, id, Number(ifMatch)) };
  }

  // --- Change orders -----------------------------------------------------
  @Post(':id/change-orders')
  @RequirePermission('contract:create')
  async createChangeOrder(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateChangeOrderDto) {
    return { data: await this.contracts.createChangeOrder(ctx, id, dto) };
  }

  @Patch('change-orders/:coId')
  @RequirePermission('contract:create')
  async updateChangeOrder(
    @CurrentContext() ctx: RequestContext,
    @Param('coId') coId: string,
    @Body() dto: UpdateChangeOrderDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.contracts.updateChangeOrder(ctx, coId, dto, Number(ifMatch)) };
  }

  @Post('change-orders/:coId/submit')
  @RequirePermission('contract:create')
  async submitChangeOrder(@CurrentContext() ctx: RequestContext, @Param('coId') coId: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.contracts.submitChangeOrder(ctx, coId, Number(ifMatch)) };
  }

  @Post('change-orders/:coId/approve')
  @RequirePermission('contract:approve')
  async approveChangeOrder(@CurrentContext() ctx: RequestContext, @Param('coId') coId: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.contracts.approveChangeOrder(ctx, coId, Number(ifMatch)) };
  }

  @Post('change-orders/:coId/reject')
  @RequirePermission('contract:approve')
  async rejectChangeOrder(
    @CurrentContext() ctx: RequestContext,
    @Param('coId') coId: string,
    @Body() dto: DecideDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.contracts.rejectChangeOrder(ctx, coId, dto, Number(ifMatch)) };
  }
}
