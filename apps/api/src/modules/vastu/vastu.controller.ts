import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { versionOf } from '../../common/db/tenant-helpers';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CheckVastuDto, CreateVastuDto, SaveVastuDto } from './vastu.dto';
import { VastuService } from './vastu.service';
import { ROOM_RULES, checkRooms } from './vastu.util';

@Controller('vastu')
export class VastuController {
  constructor(private readonly vastu: VastuService) {}

  @Get('guide') @RequirePermission('drawing:read')
  guide() { return { data: ROOM_RULES }; }

  /** Works out the result without saving anything. */
  @Post('check') @HttpCode(200) @RequirePermission('drawing:read')
  check(@Body() dto: CheckVastuDto) { return { data: checkRooms(dto.rooms, dto.frame, dto.topDirection ?? null) }; }

  @Get('reviews') @RequirePermission('drawing:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.vastu.list(ctx, projectId) };
  }

  @Post('reviews') @RequirePermission('drawing:create')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateVastuDto) { return { data: await this.vastu.create(ctx, dto) }; }

  @Put('reviews/:id') @RequirePermission('drawing:create')
  async save(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SaveVastuDto, @Headers('if-match') ifMatch?: string) {
    return { data: await this.vastu.save(ctx, id, dto, versionOf(ifMatch)) };
  }

  @Delete('reviews/:id') @RequirePermission('drawing:create')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.vastu.remove(ctx, id) }; }
}
