import { Module } from '@nestjs/common';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { ProjectsController } from './projects.controller';
import { AuthModule } from '../auth/auth.module';
import { ProjectSummaryService } from './project-summary.service';
import { ProjectsService } from './projects.service';

@Module({
  imports: [SubscriptionsModule, AuthModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectSummaryService],
})
export class ProjectsModule {}
