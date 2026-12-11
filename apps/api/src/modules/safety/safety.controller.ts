import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ReportIncidentDto } from './dto/report-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { CreateEmergencyContactDto } from './dto/emergency-contact.dto';
import { SafetyService } from './safety.service';

@Controller('safety')
export class SafetyController {
  constructor(private readonly safety: SafetyService) {}

  @Post('incidents')
  @RequirePermission('safety:create')
  async report(
    @CurrentContext() ctx: RequestContext,
    @Body() dto: ReportIncidentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return { data: await this.safety.report(ctx, dto, idempotencyKey) };
  }

  @Get('incidents')
  @RequirePermission('safety:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.safety.list(ctx, projectId) };
  }

  @Get('analytics')
  @RequirePermission('safety:read')
  async analytics(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    if (!projectId) throw new BadRequestException('projectId query parameter is required');
    return { data: await this.safety.analytics(ctx, projectId) };
  }

  @Get('incidents/:id')
  @RequirePermission('safety:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.safety.get(ctx, id) };
  }

  @Patch('incidents/:id')
  @RequirePermission('safety:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateIncidentDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.safety.update(ctx, id, dto, Number(ifMatch)) };
  }

  // No @RequirePermission: any active member may read emergency contacts.
  @Get('emergency-contacts')
  async emergencyContacts(@CurrentContext() ctx: RequestContext, @Query('projectId') projectId?: string) {
    return { data: await this.safety.listEmergencyContacts(ctx, projectId) };
  }

  @Post('emergency-contacts')
  @RequirePermission('safety:manage')
  async addContact(@CurrentContext() ctx: RequestContext, @Body() dto: CreateEmergencyContactDto) {
    return { data: await this.safety.addEmergencyContact(ctx, dto) };
  }
}
