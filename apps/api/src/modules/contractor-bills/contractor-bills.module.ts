import { Module } from '@nestjs/common';
import { ContractorBillsController } from './contractor-bills.controller';
import { ContractorBillsService } from './contractor-bills.service';

@Module({
  controllers: [ContractorBillsController],
  providers: [ContractorBillsService],
})
export class ContractorBillsModule {}
