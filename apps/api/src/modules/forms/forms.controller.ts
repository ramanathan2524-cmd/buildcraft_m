import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateSubmissionDto, CreateTemplateDto, UpdateTemplateDto } from './dto/forms.dto';
import { FormsService } from './forms.service';

@Controller('form-templates')
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get()
  @RequirePermission('form:read')
  async list(@CurrentContext() ctx: RequestContext, @Query('status') status?: string) {
    return { data: await this.forms.listTemplates(ctx, status) };
  }

  @Post()
  @RequirePermission('form:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateTemplateDto) {
    return { data: await this.forms.createTemplate(ctx, dto) };
  }

  @Get(':id')
  @RequirePermission('form:read')
  async get(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.forms.getTemplate(ctx, id) };
  }

  @Patch(':id')
  @RequirePermission('form:manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateTemplateDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return { data: await this.forms.updateTemplate(ctx, id, dto, Number(ifMatch)) };
  }

  @Post(':id/publish')
  @RequirePermission('form:manage')
  async publish(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.forms.publishTemplate(ctx, id, Number(ifMatch)) };
  }

  @Post(':id/archive')
  @RequirePermission('form:manage')
  async archive(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Headers('if-match') ifMatch?: string) {
    return { data: await this.forms.archiveTemplate(ctx, id, Number(ifMatch)) };
  }

  @Get(':id/submissions')
  @RequirePermission('form:read')
  async listSubmissions(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.forms.listSubmissions(ctx, id) };
  }

  // Export all submissions as CSV (staff-only). Returns { filename, csv } for a
  // client-side download, mirroring the payroll export.
  @Get(':id/submissions/export')
  @RequirePermission('form:manage')
  async exportSubmissions(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.forms.exportSubmissionsCsv(ctx, id) };
  }

  @Post(':id/submissions')
  @RequirePermission('form:submit')
  async submit(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateSubmissionDto) {
    return { data: await this.forms.createSubmission(ctx, id, dto) };
  }
}
