import { Module } from '@nestjs/common';
import { SubmittalsController } from './submittals.controller';
import { SubmittalsService } from './submittals.service';

@Module({
  controllers: [SubmittalsController],
  providers: [SubmittalsService],
})
export class SubmittalsModule {}
