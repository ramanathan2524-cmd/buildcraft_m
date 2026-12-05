import { Module } from '@nestjs/common';
import { PayrollRunsController, WageRatesController } from './payroll.controller';
import { PayrollService } from './payroll.service';

@Module({
  controllers: [WageRatesController, PayrollRunsController],
  providers: [PayrollService],
})
export class PayrollModule {}
