import { Module } from '@nestjs/common';
import { HandoverController } from './handover.controller';
import { PublicHandoverController } from './public-handover.controller';
import { HandoverService } from './handover.service';

@Module({
  controllers: [HandoverController, PublicHandoverController],
  providers: [HandoverService],
})
export class HandoverModule {}
