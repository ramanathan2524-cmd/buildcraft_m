import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/drawings/drawings_screen.dart';
import 'package:buildcraft_mobile/features/drawings/drawing_detail_screen.dart';
import 'package:buildcraft_mobile/features/drawings/drawings_repository.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/tasks/tasks_screen.dart';
import 'package:buildcraft_mobile/features/tasks/tasks_repository.dart';
import 'package:buildcraft_mobile/features/finance/finance_screen.dart';
import 'package:buildcraft_mobile/features/finance/finance_repository.dart';

void main() {
  final sheet = Drawing(
      id: '1',
      projectId: 'p',
      number: 'A-101',
      title: 'Ground floor',
      discipline: 'architectural',
      status: 'draft');
  Future<void> open(
      WidgetTester t, Widget screen, List<Override> overrides) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(320, 720);
    addTearDown(t.view.reset);
    await t.pumpWidget(ProviderScope(overrides: [
      projectsProvider.overrideWith((_) async => [
            Project(id: 'p', name: 'City Centre Arts and Architecture Pavilion')
          ]),
      permissionsProvider
          .overrideWith((_) async => {'drawing:create', 'task:update'}),
      ...overrides,
    ], child: MaterialApp(theme: buildCraftTheme(), home: screen)));
    await t.pumpAndSettle();
  }

  testWidgets('register filters by sheet number and discipline', (t) async {
    await open(t, const DrawingsScreen(), [
      drawingsProvider.overrideWith((_) async => [sheet])
    ]);
    await t.enterText(find.byType(TextField), 'MEP');
    await t.pumpAndSettle();
    expect(find.text('No matching sheets'), findsOneWidget);
    for (final term in ['A-101', 'archit', 'floor']) {
      await t.enterText(find.byType(TextField), term);
      await t.pumpAndSettle();
      expect(find.text('Ground floor'), findsOneWidget);
    }
  });
  testWidgets(
      'revision requires a code and cannot be approved by a creator alone',
      (t) async {
    await open(t, const DrawingDetailScreen(id: '1'), [
      drawingDetailProvider('1')
          .overrideWith((_) async => DrawingDetail(drawing: sheet, revisions: [
                DrawingRevision(
                    id: 'rev',
                    revision: 'P01',
                    status: 'draft',
                    mediaAssetId: null,
                    notes: 'General arrangement')
              ]))
    ]);
    expect(find.byTooltip('Approve revision'), findsNothing);
    await t.tap(find.text('New revision'));
    await t.pumpAndSettle();
    await t.tap(find.text('Save revision'));
    await t.pumpAndSettle();
    expect(find.text('Enter a revision code.'), findsOneWidget);
  });
  testWidgets('active and blocked tasks exclude completed work', (t) async {
    await open(t, const TasksScreen(), [
      myTasksProvider.overrideWith((_) async => [
            TaskItem(
                id: 't',
                title: 'Facade',
                status: 'blocked',
                version: 1,
                priority: 'urgent'),
            TaskItem(
                id: 'u', title: 'Site visit', status: 'verified', version: 1),
          ])
    ]);
    expect(find.text('1 of 2 completed'), findsOneWidget);
    await t.tap(find.widgetWithText(ChoiceChip, 'Blocked'));
    await t.pumpAndSettle();
    expect(find.text('Facade'), findsOneWidget);
    expect(find.text('Site visit'), findsNothing);
  });
  testWidgets('finance sums code balances and flags an overrun', (t) async {
    await open(t, const FinanceScreen(), [
      expensesProvider.overrideWith((_) async => []),
      budgetVsActualProvider.overrideWith((_) async => [
            BudgetLine(code: 'A', name: 'Finishes', budget: 1000, actual: 1200),
            BudgetLine(code: 'B', name: 'Flooring', budget: 200, actual: 100),
          ])
    ]);
    expect(find.text('OVER BUDGET'), findsOneWidget);
    expect(find.text('100'), findsOneWidget);
  });
}
