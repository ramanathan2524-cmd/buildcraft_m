import { Body, Controller, Delete, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { versionOf } from '../../common/db/tenant-helpers';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { CreateEntryDto, CreateInvestmentDto, SaveInvestmentDto, SaveInvestorDto } from './investors.dto';
import { InvestorsService } from './investors.service';

@Controller('investors')
export class InvestorsController {
  constructor(private readonly investors: InvestorsService) {}

  @Get() @RequirePermission('investor:read')
  async list(@CurrentContext() ctx: RequestContext) { return { data: await this.investors.list(ctx) }; }

  @Post() @RequirePermission('investor:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: SaveInvestorDto) { return { data: await this.investors.create(ctx, dto) }; }

  @Put('investments/:id') @RequirePermission('investor:manage')
  async saveInvestment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SaveInvestmentDto, @Headers('if-match') v?: string) {
    return { data: await this.investors.saveInvestment(ctx, id, dto, versionOf(v)) };
  }

  @Delete('investments/:id') @RequirePermission('investor:manage')
  async removeInvestment(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.investors.removeInvestment(ctx, id) }; }

  @Post('investments/:id/entries') @RequirePermission('investor:manage')
  async addEntry(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateEntryDto) { return { data: await this.investors.addEntry(ctx, id, dto) }; }

  @Delete('entries/:id') @RequirePermission('investor:manage')
  async removeEntry(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.investors.removeEntry(ctx, id) }; }

  @Put(':id') @RequirePermission('investor:manage')
  async save(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: SaveInvestorDto, @Headers('if-match') v?: string) {
    return { data: await this.investors.save(ctx, id, dto, versionOf(v)) };
  }

  @Delete(':id') @RequirePermission('investor:manage')
  async remove(@CurrentContext() ctx: RequestContext, @Param('id') id: string) { return { data: await this.investors.remove(ctx, id) }; }

  @Post(':id/investments') @RequirePermission('investor:manage')
  async addInvestment(@CurrentContext() ctx: RequestContext, @Param('id') id: string, @Body() dto: CreateInvestmentDto) { return { data: await this.investors.addInvestment(ctx, id, dto) }; }
}
