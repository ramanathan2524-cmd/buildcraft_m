import { Module } from '@nestjs/common';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { PlatformPurgeController } from './platform-purge.controller';

@Module({
  controllers: [AccountController, PlatformPurgeController],
  providers: [AccountService],
})
export class AccountModule {}
