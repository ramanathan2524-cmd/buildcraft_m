import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/api_client.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';
import 'package:buildcraft_mobile/features/approvals/approvals_screen.dart';
import 'package:buildcraft_mobile/features/assets/asset_detail_screen.dart';
import 'package:buildcraft_mobile/features/assets/assets_screen.dart';
import 'package:buildcraft_mobile/features/attendance/attendance_screen.dart';
import 'package:buildcraft_mobile/features/auth/login_screen.dart';
import 'package:buildcraft_mobile/features/chat/channel_screen.dart';
import 'package:buildcraft_mobile/features/chat/chat_screen.dart';
import 'package:buildcraft_mobile/features/daily_reports/daily_report_detail_screen.dart';
import 'package:buildcraft_mobile/features/daily_reports/daily_reports_screen.dart';
import 'package:buildcraft_mobile/features/drawings/drawing_detail_screen.dart';
import 'package:buildcraft_mobile/features/drawings/drawing_viewer_screen.dart';
import 'package:buildcraft_mobile/features/drawings/drawings_screen.dart';
import 'package:buildcraft_mobile/features/equipment/equipment_detail_screen.dart';
import 'package:buildcraft_mobile/features/equipment/equipment_screen.dart';
import 'package:buildcraft_mobile/features/finance/finance_screen.dart';
import 'package:buildcraft_mobile/features/forms/form_fill_screen.dart';
import 'package:buildcraft_mobile/features/forms/forms_screen.dart';
import 'package:buildcraft_mobile/features/handover/handover_detail_screen.dart';
import 'package:buildcraft_mobile/features/handover/handover_screen.dart';
import 'package:buildcraft_mobile/features/home/home_screen.dart';
import 'package:buildcraft_mobile/features/inspections/inspection_detail_screen.dart';
import 'package:buildcraft_mobile/features/inspections/inspections_screen.dart';
import 'package:buildcraft_mobile/features/issues/issues_screen.dart';
import 'package:buildcraft_mobile/features/leads/leads_screen.dart';
import 'package:buildcraft_mobile/features/leave/leave_screen.dart';
import 'package:buildcraft_mobile/features/maintenance/maintenance_screen.dart';
import 'package:buildcraft_mobile/features/media/project_files_screen.dart';
import 'package:buildcraft_mobile/features/meetings/meeting_detail_screen.dart';
import 'package:buildcraft_mobile/features/meetings/meetings_screen.dart';
import 'package:buildcraft_mobile/features/ncrs/ncrs_screen.dart';
import 'package:buildcraft_mobile/features/notifications/notifications_screen.dart';
import 'package:buildcraft_mobile/features/onboarding/onboarding_screen.dart';
import 'package:buildcraft_mobile/features/planning/planning_screen.dart';
import 'package:buildcraft_mobile/features/portfolio/portfolio_screen.dart';
import 'package:buildcraft_mobile/features/projects/project_setup_screen.dart';
import 'package:buildcraft_mobile/features/proposals/proposal_detail_screen.dart';
import 'package:buildcraft_mobile/features/proposals/proposals_screen.dart';
import 'package:buildcraft_mobile/features/reports/report_detail_screen.dart';
import 'package:buildcraft_mobile/features/reports/reports_screen.dart';
import 'package:buildcraft_mobile/features/rfis/rfis_screen.dart';
import 'package:buildcraft_mobile/features/rfqs/rfq_detail_screen.dart';
import 'package:buildcraft_mobile/features/rfqs/rfqs_screen.dart';
import 'package:buildcraft_mobile/features/safety/safety_screen.dart';
import 'package:buildcraft_mobile/features/submittals/submittal_detail_screen.dart';
import 'package:buildcraft_mobile/features/submittals/submittals_screen.dart';
import 'package:buildcraft_mobile/features/support/support_screen.dart';
import 'package:buildcraft_mobile/features/support/ticket_detail_screen.dart';
import 'package:buildcraft_mobile/features/sync/sync_screen.dart';
import 'package:buildcraft_mobile/features/tasks/task_comments_screen.dart';
import 'package:buildcraft_mobile/features/tasks/tasks_screen.dart';
import 'package:buildcraft_mobile/features/transmittals/transmittal_detail_screen.dart';
import 'package:buildcraft_mobile/features/transmittals/transmittals_screen.dart';

// All routes must render on a narrow phone even when data is unavailable.
class OfflineApi implements ApiClient {
  @override
  Future<Response<T>> get<T>(String path,
          {Map<String, dynamic>? query}) async =>
      throw StateError('offline');
  @override
  Future<Response<T>> post<T>(String path,
          {Object? body, Map<String, String>? headers}) async =>
      throw StateError('offline');
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  for (final screen in const <Widget>[
    ApprovalsScreen(),
    AssetDetailScreen(id: 'example'),
    AssetsScreen(),
    AttendanceScreen(),
    LoginScreen(),
    ChannelScreen(channelId: 'example'),
    ChatScreen(),
    DailyReportDetailScreen(id: 'example'),
    DailyReportsScreen(),
    DrawingDetailScreen(id: 'example'),
    DrawingViewerScreen(mediaAssetId: 'example', title: 'example'),
    DrawingsScreen(),
    EquipmentDetailScreen(id: 'example'),
    EquipmentScreen(),
    FinanceScreen(),
    FormFillScreen(id: 'example'),
    FormsScreen(),
    HandoverDetailScreen(id: 'example'),
    HandoverScreen(),
    HomeScreen(),
    InspectionDetailScreen(id: 'example'),
    InspectionsScreen(),
    IssuesScreen(),
    LeadsScreen(),
    LeaveScreen(),
    MaintenanceScreen(),
    ProjectFilesScreen(),
    MeetingDetailScreen(id: 'example'),
    MeetingsScreen(),
    NcrsScreen(),
    NotificationsScreen(),
    OnboardingScreen(),
    PlanningScreen(),
    PortfolioScreen(),
    ProjectSetupScreen(invite: false),
    ProposalDetailScreen(id: 'example'),
    ProposalsScreen(),
    ReportDetailScreen(id: 'example'),
    ReportsScreen(),
    RfisScreen(),
    RfqDetailScreen(id: 'example'),
    RfqsScreen(),
    SafetyScreen(),
    SubmittalDetailScreen(id: 'example'),
    SubmittalsScreen(),
    SupportScreen(),
    TicketDetailScreen(id: 'example'),
    SyncScreen(),
    TaskCommentsScreen(taskId: 'example'),
    TasksScreen(),
    TransmittalDetailScreen(id: 'example'),
    TransmittalsScreen(),
  ]) {
    testWidgets('compact layout — ${screen.runtimeType}', (t) async {
      t.view.devicePixelRatio = 1;
      t.view.physicalSize = const Size(320, 640);
      addTearDown(t.view.reset);
      await t.pumpWidget(ProviderScope(overrides: [
        apiClientProvider.overrideWithValue(OfflineApi()),
        activeRoleProvider.overrideWithValue('SiteEngineer'),
        onboardingProvider.overrideWith((_) async => OnboardingStatus(
            needsOnboarding: false, memberships: [], invitations: [])),
        permissionsProvider.overrideWith((_) async => {
              'task:read',
              'drawing:read',
              'report:create',
              'issue:create',
              'inspection:create',
              'media:create'
            }),
        projectsProvider.overrideWith((_) async => [
              Project(
                  id: 'example',
                  name: 'City Centre Arts and Architecture Pavilion')
            ]),
      ], child: MaterialApp(theme: buildCraftTheme(), home: screen)));
      await t.pumpAndSettle(const Duration(milliseconds: 100),
          EnginePhase.sendSemanticsUpdate, const Duration(seconds: 3));
      expect(find.byType(Scaffold), findsWidgets);
    });
  }
}
