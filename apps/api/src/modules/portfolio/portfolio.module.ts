import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AlertsService } from './alerts.service';
import { PortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PortfolioController],
  providers: [PortfolioService, AlertsService],
  exports: [AlertsService, PortfolioService], // the scheduled-jobs runner + reports roll-up consume these
})
export class PortfolioModule {}
