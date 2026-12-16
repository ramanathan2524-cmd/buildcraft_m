import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentContext } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { AccountService } from './account.service';
import { CloseAccountDto } from './dto/account.dto';

@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('export')
  @RequirePermission('org:administer')
  async export(@CurrentContext() ctx: RequestContext) {
    return { data: await this.account.exportData(ctx) };
  }

  @Get('closure')
  @RequirePermission('org:administer')
  async status(@CurrentContext() ctx: RequestContext) {
    return { data: await this.account.status(ctx) };
  }

  @Post('close')
  @RequirePermission('org:administer')
  async close(@CurrentContext() ctx: RequestContext, @Body() dto: CloseAccountDto) {
    return { data: await this.account.close(ctx, dto.reason) };
  }

  @Post('reopen')
  @RequirePermission('org:administer')
  async reopen(@CurrentContext() ctx: RequestContext) {
    return { data: await this.account.reopen(ctx) };
  }
}
