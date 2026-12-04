import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { ScheduledJobsController } from './scheduled-jobs.controller';
import { ScheduledJobsService } from './scheduled-jobs.service';

@Module({
  imports: [MaintenanceModule, PortfolioModule, WebhooksModule],
  controllers: [ScheduledJobsController],
  providers: [ScheduledJobsService],
})
export class ScheduledJobsModule {}
