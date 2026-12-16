import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { RetentionModule } from '../retention/retention.module';
import { ReportsModule } from '../reports/reports.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { ScheduledJobsController } from './scheduled-jobs.controller';
import { ScheduledJobsService } from './scheduled-jobs.service';

@Module({
  imports: [MaintenanceModule, PortfolioModule, WebhooksModule, RetentionModule, ReportsModule, SubscriptionsModule],
  controllers: [ScheduledJobsController],
  providers: [ScheduledJobsService],
})
export class ScheduledJobsModule {}
