import '../features/media/project_files_screen.dart';
import '../features/projects/project_setup_screen.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../core/env.dart';
import '../core/supabase_client.dart';
import '../features/auth/login_screen.dart';
import '../features/onboarding/onboarding_screen.dart';
import '../features/home/home_screen.dart';
import '../features/attendance/attendance_screen.dart';
import '../features/tasks/tasks_screen.dart';
import '../features/tasks/task_comments_screen.dart';
import '../features/safety/safety_screen.dart';
import '../features/transmittals/transmittals_screen.dart';
import '../features/transmittals/transmittal_detail_screen.dart';
import '../features/issues/issues_screen.dart';
import '../features/rfis/rfis_screen.dart';
import '../features/drawings/drawings_screen.dart';
import '../features/drawings/drawing_detail_screen.dart';
import '../features/submittals/submittals_screen.dart';
import '../features/submittals/submittal_detail_screen.dart';
import '../features/ncrs/ncrs_screen.dart';
import '../features/inspections/inspections_screen.dart';
import '../features/inspections/inspection_detail_screen.dart';
import '../features/daily_reports/daily_reports_screen.dart';
import '../features/daily_reports/daily_report_detail_screen.dart';
import '../features/equipment/equipment_screen.dart';
import '../features/equipment/equipment_detail_screen.dart';
import '../features/rfqs/rfqs_screen.dart';
import '../features/rfqs/rfq_detail_screen.dart';
import '../features/approvals/approvals_screen.dart';
import '../features/chat/chat_screen.dart';
import '../features/chat/channel_screen.dart';
import '../features/building/building_screen.dart';
import '../features/land/land_screen.dart';
import '../features/permits/permits_screen.dart';
import '../features/studio/investors_screen.dart';
import '../features/studio/project_screen.dart';
import '../features/studio/properties_screen.dart';
import '../features/studio/quote_checks_screen.dart';
import '../features/studio/vastu_screen.dart';
import '../features/studio/vendors_screen.dart';
import '../features/leave/leave_screen.dart';
import '../features/meetings/meetings_screen.dart';
import '../features/meetings/meeting_detail_screen.dart';
import '../features/assets/assets_screen.dart';
import '../features/assets/asset_detail_screen.dart';
import '../features/maintenance/maintenance_screen.dart';
import '../features/handover/handover_screen.dart';
import '../features/handover/handover_detail_screen.dart';
import '../features/portfolio/portfolio_screen.dart';
import '../features/support/support_screen.dart';
import '../features/support/ticket_detail_screen.dart';
import '../features/notifications/notifications_screen.dart';
import '../features/leads/leads_screen.dart';
import '../features/proposals/proposals_screen.dart';
import '../features/proposals/proposal_detail_screen.dart';
import '../features/planning/planning_screen.dart';
import '../features/forms/forms_screen.dart';
import '../features/forms/form_fill_screen.dart';
import '../features/finance/finance_screen.dart';
import '../features/reports/reports_screen.dart';
import '../features/reports/report_detail_screen.dart';
import '../features/sync/sync_screen.dart';
import '../features/org/org_providers.dart';

/// Re-runs GoRouter redirects whenever the auth state changes.
class _AuthRefresh extends ChangeNotifier {
  _AuthRefresh() {
    if (Env.configured) {
      _sub = supabase.auth.onAuthStateChange.listen((_) => notifyListeners());
    }
  }
  StreamSubscription<dynamic>? _sub;
  void membershipChanged() => notifyListeners();
  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }
}

final goRouterProvider = Provider<GoRouter>((ref) {
  final refresh = _AuthRefresh();
  ref.onDispose(refresh.dispose);
  if (Env.configured && !Env.preview) {
    ref.listen(onboardingProvider, (_, next) {
      if (next.hasValue && !next.isLoading) refresh.membershipChanged();
    });
  }

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final loc = state.matchedLocation;
      // PREVIEW bypasses the auth gate so the UI can be walked without a backend.
      final signedIn = Env.preview || (Env.configured && supabase.auth.currentSession != null);
      if (!signedIn) return loc == '/login' ? null : '/login';
      if (Env.preview) return (loc == '/login' || loc == '/onboarding') ? '/' : null;

      final onboarding = ref.read(onboardingProvider).valueOrNull;
      final needsOnboarding = onboarding?.needsOnboarding ?? false;
      if (needsOnboarding) return loc == '/onboarding' ? null : '/onboarding';
      if (loc == '/login' || loc == '/onboarding') return '/';
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingScreen()),
      GoRoute(path: '/', builder: (_, __) => const HomeScreen()),
      GoRoute(path: '/projects/new', builder: (_, __) => const ProjectSetupScreen(invite:false)),
      GoRoute(path: '/projects/invite', builder: (_, __) => const ProjectSetupScreen(invite:true)),
      GoRoute(path: '/attendance', builder: (_, __) => const AttendanceScreen()),
      GoRoute(path: '/tasks', builder: (_, __) => const TasksScreen()),
      GoRoute(
        path: '/tasks/:id/comments',
        builder: (_, state) =>
            TaskCommentsScreen(taskId: state.pathParameters['id']!, title: state.extra as String?),
      ),
      GoRoute(path: '/safety', builder: (_, __) => const SafetyScreen()),
      GoRoute(path: '/transmittals', builder: (_, __) => const TransmittalsScreen()),
      GoRoute(
        path: '/transmittals/:id',
        builder: (_, state) => TransmittalDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/issues', builder: (_, __) => const IssuesScreen()),
      GoRoute(path: '/rfis', builder: (_, __) => const RfisScreen()),
      GoRoute(path: '/files', builder: (_, __) => const ProjectFilesScreen()),
      GoRoute(path: '/drawings', builder: (_, __) => const DrawingsScreen()),
      GoRoute(
        path: '/drawings/:id',
        builder: (_, state) => DrawingDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/submittals', builder: (_, __) => const SubmittalsScreen()),
      GoRoute(
        path: '/submittals/:id',
        builder: (_, state) => SubmittalDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/ncrs', builder: (_, __) => const NcrsScreen()),
      GoRoute(path: '/inspections', builder: (_, __) => const InspectionsScreen()),
      GoRoute(
        path: '/inspections/:id',
        builder: (_, state) => InspectionDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/daily-reports', builder: (_, __) => const DailyReportsScreen()),
      GoRoute(
        path: '/daily-reports/:id',
        builder: (_, state) => DailyReportDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/equipment', builder: (_, __) => const EquipmentScreen()),
      GoRoute(
        path: '/equipment/:id',
        builder: (_, state) => EquipmentDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/rfqs', builder: (_, __) => const RfqsScreen()),
      GoRoute(
        path: '/rfqs/:id',
        builder: (_, state) => RfqDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/approvals', builder: (_, __) => const ApprovalsScreen()),
      GoRoute(path: '/chat', builder: (_, __) => const ChatScreen()),
      GoRoute(
        path: '/chat/:id',
        builder: (_, state) =>
            ChannelScreen(channelId: state.pathParameters['id']!, title: state.extra as String?),
      ),
      GoRoute(path: '/land', builder: (_, __) => const LandScreen()),
      GoRoute(path: '/building', builder: (_, __) => const BuildingScreen()),
      GoRoute(path: '/permits', builder: (_, __) => const PermitsScreen()),
      GoRoute(path: '/project', builder: (_, __) => const ProjectScreen()),
      GoRoute(path: '/vastu', builder: (_, __) => const VastuScreen()),
      GoRoute(path: '/quote-checks', builder: (_, __) => const QuoteChecksScreen()),
      GoRoute(path: '/vendors', builder: (_, __) => const VendorsScreen()),
      GoRoute(path: '/investors', builder: (_, __) => const InvestorsScreen()),
      GoRoute(path: '/properties', builder: (_, __) => const PropertiesScreen()),
      GoRoute(path: '/leave', builder: (_, __) => const LeaveScreen()),
      GoRoute(path: '/meetings', builder: (_, __) => const MeetingsScreen()),
      GoRoute(
        path: '/meetings/:id',
        builder: (_, state) => MeetingDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/assets', builder: (_, __) => const AssetsScreen()),
      GoRoute(
        path: '/assets/:id',
        builder: (_, state) => AssetDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/maintenance', builder: (_, __) => const MaintenanceScreen()),
      GoRoute(path: '/handover', builder: (_, __) => const HandoverScreen()),
      GoRoute(
        path: '/handover/:id',
        builder: (_, state) => HandoverDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/portfolio', builder: (_, __) => const PortfolioScreen()),
      GoRoute(path: '/support', builder: (_, __) => const SupportScreen()),
      GoRoute(
        path: '/support/:id',
        builder: (_, state) => TicketDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/notifications', builder: (_, __) => const NotificationsScreen()),
      GoRoute(path: '/leads', builder: (_, __) => const LeadsScreen()),
      GoRoute(path: '/proposals', builder: (_, __) => const ProposalsScreen()),
      GoRoute(
        path: '/proposals/:id',
        builder: (_, state) => ProposalDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/planning', builder: (_, __) => const PlanningScreen()),
      GoRoute(path: '/forms', builder: (_, __) => const FormsScreen()),
      GoRoute(
        path: '/forms/:id',
        builder: (_, state) => FormFillScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/finance', builder: (_, __) => const FinanceScreen()),
      GoRoute(path: '/reports', builder: (_, __) => const ReportsScreen()),
      GoRoute(
        path: '/reports/:id',
        builder: (_, state) => ReportDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/sync', builder: (_, __) => const SyncScreen()),
    ],
  );
});
