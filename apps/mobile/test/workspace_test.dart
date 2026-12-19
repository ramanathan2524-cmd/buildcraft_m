import 'package:buildcraft_mobile/features/projects/project_setup_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/features/home/home_screen.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';
import 'package:buildcraft_mobile/features/tasks/tasks_repository.dart';
import 'package:buildcraft_mobile/features/notifications/notifications_repository.dart';
import 'package:buildcraft_mobile/features/attendance/attendance_repository.dart';
import 'package:buildcraft_mobile/features/attendance/attendance_screen.dart';
import 'package:buildcraft_mobile/features/onboarding/onboarding_screen.dart';

class Recorder implements AttendanceRepository {
  final calls = <Map<String, dynamic>>[];
  @override
  Future<Map<String, dynamic>> checkIn(
      {required String projectId,
      String? siteId,
      double? lat,
      double? lng,
      bool gpsException = false,
      String? exceptionReason}) async {
    calls.add({
      'project': projectId,
      'lat': lat,
      'lng': lng,
      'reason': exceptionReason,
      'exception': gpsException
    });
    return {};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget workspace(String role, Set<String> permissions,
        {Widget screen = const HomeScreen(),
        Recorder? recorder,
        ThemeData? theme}) =>
    ProviderScope(
        overrides: [
          activeRoleProvider.overrideWithValue(role),
          onboardingProvider.overrideWith((_) async => OnboardingStatus(
              needsOnboarding: false, memberships: [], invitations: [])),
          permissionsProvider.overrideWith((_) async => permissions),
          projectsProvider.overrideWith((_) async => [
                Project(id: '1', name: 'Parkside House'),
                Project(id: '2', name: 'River Studio')
              ]),
          notificationsProvider.overrideWith((_) async => []),
          myTasksProvider.overrideWith((_) async => [
                TaskItem(
                    id: '1',
                    title: 'Review courtyard elevation',
                    status: 'open',
                    version: 1)
              ]),
          checkInLocationProvider.overrideWithValue(() async => (12.2, 78.1)),
          if (recorder != null)
            attendanceRepositoryProvider.overrideWithValue(recorder),
        ],
        child: MaterialApp(
            debugShowCheckedModeBanner: false, theme: theme, home: screen));

void main() {
  testWidgets('owner sees project administration and invite validation',
      (tester) async {
    const permissions = {'project:create', 'membership:administer'};
    await tester.pumpWidget(workspace('OrganizationOwner', permissions));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Account'));
    await tester.pumpAndSettle();
    expect(find.text('New project'), findsOneWidget);
    expect(find.text('Invite to project'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(workspace('OrganizationOwner', permissions,
        screen: const ProjectSetupScreen(invite: true)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create invitation'));
    await tester.pumpAndSettle();
    expect(find.text('Enter a valid email.'), findsOneWidget);
  });
  testWidgets('new project requires a meaningful name', (tester) async {
    await tester.pumpWidget(workspace('OrganizationOwner', {'project:create'},
        screen: const ProjectSetupScreen(invite: false)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create project'));
    await tester.pumpAndSettle();
    expect(
        find.text('Enter a name of at least two characters.'), findsOneWidget);
  });

  testWidgets('worker can find drawings but not finance and switch project',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 700);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(workspace('Worker', {
      'drawing:read',
      'task:read',
      'rfi:read',
      'attendance:create',
      'issue:read',
      'safety:create'
    }));
    await tester.pumpAndSettle();
    expect(find.text('Drawings'), findsOneWidget);
    await tester.tap(find.text('Switch project'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('River Studio'));
    await tester.pumpAndSettle();
    expect(find.text('River Studio'), findsOneWidget);
    await tester.tap(find.text('Tools'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'finance');
    await tester.pumpAndSettle();
    expect(find.text('No matching tools'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'draw');
    await tester.pumpAndSettle();
    expect(find.text('Drawings'), findsOneWidget);
  });
  testWidgets('client sees handover without staff actions', (tester) async {
    await tester.pumpWidget(
        workspace('Client', {'handover:read', 'report:read', 'form:read'}));
    await tester.pumpAndSettle();
    expect(find.text('Handover'), findsOneWidget);
    expect(find.text('Attendance'), findsNothing);
    expect(find.text('Team chat'), findsNothing);
  });
  testWidgets('onboarding offers firm creation and invitation entry',
      (tester) async {
    await tester
        .pumpWidget(workspace('Member', {}, screen: const OnboardingScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Start a new firm'));
    await tester.pumpAndSettle();
    expect(find.text('Firm name'), findsOneWidget);
    await tester.tap(find.text('Use an invitation'));
    await tester.pumpAndSettle();
    expect(find.text('Invitation token'), findsOneWidget);
  });
  testWidgets('location sent once or a deliberate reason required',
      (tester) async {
    final recorder = Recorder();
    await tester.pumpWidget(workspace('Worker', {},
        screen: const AttendanceScreen(), recorder: recorder));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check in'));
    await tester.pumpAndSettle();
    expect(recorder.calls.single['lat'], 12.2);
    expect(recorder.calls.single['lng'], 78.1);
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check in'));
    await tester.pumpAndSettle();
    expect(recorder.calls.length, 1);
    await tester.enterText(find.byType(TextField), 'No reception');
    await tester.tap(find.text('Check in'));
    await tester.pumpAndSettle();
    expect(recorder.calls.last, {
      'project': '1',
      'lat': null,
      'lng': null,
      'reason': 'No reception',
      'exception': true
    });
  });
}
