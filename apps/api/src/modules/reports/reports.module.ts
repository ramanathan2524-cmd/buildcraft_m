import { Module } from '@nestjs/common';
import { LeadsModule } from '../leads/leads.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [PortfolioModule, LeadsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService], // the scheduled-jobs runner dispatches to it
})
export class ReportsModule {}
