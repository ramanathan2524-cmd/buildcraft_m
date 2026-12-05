import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto } from './dto/api-keys.dto';

@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Get()
  @RequirePermission('apikey:read')
  async list(@CurrentContext() ctx: RequestContext) {
    return { data: await this.apiKeys.list(ctx) };
  }

  @Post()
  @RequirePermission('apikey:manage')
  async create(@CurrentContext() ctx: RequestContext, @Body() dto: CreateApiKeyDto) {
    // `secret` is present only on this response — it is never stored or returned again.
    return { data: await this.apiKeys.create(ctx, dto) };
  }

  @Delete(':id')
  @RequirePermission('apikey:manage')
  async revoke(@CurrentContext() ctx: RequestContext, @Param('id') id: string) {
    return { data: await this.apiKeys.revoke(ctx, id) };
  }
}
