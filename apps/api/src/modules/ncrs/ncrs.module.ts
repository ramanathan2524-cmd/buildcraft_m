import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NcrsController } from './ncrs.controller';
import { NcrsService } from './ncrs.service';

@Module({
  imports: [AuthModule],
  controllers: [NcrsController],
  providers: [NcrsService],
})
export class NcrsModule {}
