import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DbModule } from './db/db.module';
import { SecurityHeadersMiddleware } from './common/middleware/security-headers.middleware';
import { SupabaseAuthGuard } from './common/guards/supabase-auth.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { ApiKeyRateLimitGuard } from './common/guards/api-key-rate-limit.guard';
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
import { ContractorBillsModule } from './modules/contractor-bills/contractor-bills.module';
import { EstimatesModule } from './modules/estimates/estimates.module';
import { PlanningModule } from './modules/planning/planning.module';
import { SubmittalsModule } from './modules/submittals/submittals.module';
import { NcrsModule } from './modules/ncrs/ncrs.module';
import { TransmittalsModule } from './modules/transmittals/transmittals.module';
import { EquipmentModule } from './modules/equipment/equipment.module';
import { RfqsModule } from './modules/rfqs/rfqs.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { MembershipsModule } from './modules/memberships/memberships.module';
import { RolesModule } from './modules/roles/roles.module';
import { AuditModule } from './modules/audit/audit.module';
import { SyncModule } from './modules/sync/sync.module';
import { AssetsModule } from './modules/assets/assets.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { HandoverModule } from './modules/handover/handover.module';
import { PortfolioModule } from './modules/portfolio/portfolio.module';
import { ScheduledJobsModule } from './modules/scheduled-jobs/scheduled-jobs.module';
import { MeetingsModule } from './modules/meetings/meetings.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { SupportTicketsModule } from './modules/support-tickets/support-tickets.module';
import { LeadsModule } from './modules/leads/leads.module';
import { ProposalsModule } from './modules/proposals/proposals.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { FormsModule } from './modules/forms/forms.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { RetentionModule } from './modules/retention/retention.module';
import { BrandingModule } from './modules/branding/branding.module';
import { LeaveModule } from './modules/leave/leave.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { AccountModule } from './modules/account/account.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { LandModule } from './modules/land/land.module';
import { BuildingModule } from './modules/building/building.module';
import { PermitsModule } from './modules/permits/permits.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { InvestorsModule } from './modules/investors/investors.module';
import { VendorScoresModule } from './modules/vendor-scores/vendor-scores.module';
import { QuoteChecksModule } from './modules/quote-checks/quote-checks.module';
import { VastuModule } from './modules/vastu/vastu.module';
import { PlatformModule } from './modules/platform/platform.module';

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
    ContractorBillsModule,
    EstimatesModule,
    PlanningModule,
    SubmittalsModule,
    NcrsModule,
    TransmittalsModule,
    EquipmentModule,
    RfqsModule,
    ReconciliationModule,
    MembershipsModule,
    RolesModule,
    AuditModule,
    SyncModule,
    AssetsModule,
    MaintenanceModule,
    HandoverModule,
    PortfolioModule,
    ScheduledJobsModule,
    MeetingsModule,
    WebhooksModule,
    SupportTicketsModule,
    LeadsModule,
    ProposalsModule,
    ApiKeysModule,
    FormsModule,
    PayrollModule,
    RetentionModule,
    LeaveModule,
    BrandingModule,
    ReportsModule,
    SubscriptionsModule,
    AccountModule,
    PaymentsModule,
    PlatformModule,
    LandModule,
    BuildingModule,
    PermitsModule,
    PropertiesModule,
    InvestorsModule,
    VendorScoresModule,
    QuoteChecksModule,
    VastuModule,
  ],
  providers: [
    // Guard chain runs in this order:
    // 1) verify token  2) resolve+verify tenant membership
    // 3) meter API-key rate limit  4) enforce permission
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: ApiKeyRateLimitGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SecurityHeadersMiddleware).forRoutes('*');
  }
}
