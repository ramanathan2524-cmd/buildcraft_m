import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DbModule } from './db/db.module';
import { SupabaseAuthGuard } from './common/guards/supabase-auth.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { InvitationsModule } from './modules/invitations/invitations.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { MediaModule } from './modules/media/media.module';
import { IssuesModule } from './modules/issues/issues.module';
import { SafetyModule } from './modules/safety/safety.module';
import { InspectionsModule } from './modules/inspections/inspections.module';
import { DailyReportsModule } from './modules/daily-reports/daily-reports.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ChatModule } from './modules/chat/chat.module';
import { DrawingsModule } from './modules/drawings/drawings.module';
import { RfisModule } from './modules/rfis/rfis.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { FinanceModule } from './modules/finance/finance.module';
import { BillingModule } from './modules/billing/billing.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { RaBillsModule } from './modules/ra-bills/ra-bills.module';
import { ReceiptsModule } from './modules/receipts/receipts.module';
import { EstimatesModule } from './modules/estimates/estimates.module';

@Module({
  imports: [
    DbModule,
    AuthModule,
    HealthModule,
    OrganizationsModule,
    ProjectsModule,
    InvitationsModule,
    OnboardingModule,
    AttendanceModule,
    TasksModule,
    MediaModule,
    IssuesModule,
    SafetyModule,
    InspectionsModule,
    DailyReportsModule,
    ApprovalsModule,
    NotificationsModule,
    ChatModule,
    DrawingsModule,
    RfisModule,
    ProcurementModule,
    FinanceModule,
    BillingModule,
    ContractsModule,
    RaBillsModule,
    ReceiptsModule,
    EstimatesModule,
  ],
  providers: [
    // Guard chain runs in this order:
    // 1) verify token  2) resolve+verify tenant membership  3) enforce permission
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
