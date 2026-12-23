import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/api_client.dart';
import 'package:buildcraft_mobile/core/selected_project.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/building/building_repository.dart';
import 'package:buildcraft_mobile/features/notifications/notifications_repository.dart';
import 'package:buildcraft_mobile/features/org/active_org.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/permits/permits_repository.dart';
import 'package:buildcraft_mobile/features/permits/permits_screen.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';

class FakeApi implements ApiClient {
  Map<String, dynamic>? saved;
  Map<String, String>? headers;
  List<Map<String, dynamic>> rows = [];
  Response<T> _ok<T>() => Response<T>(requestOptions: RequestOptions(), data: {'data': rows} as T);
  @override
  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? query}) async => _ok();
  @override
  Future<Response<T>> post<T>(String path, {Object? body, Map<String, String>? headers}) async {
    expect(path, '/permits/start');
    rows = [
      {
        'id': 'a', 'key': 'planning', 'stage': 'before', 'title': 'Planning permission', 'authority': 'CMDA', 'why': 'Needed.', 'certain': true, 'status': 'todo',
        'documents': [{'name': 'Patta', 'done': false}], 'version': 3, 'due_on': '2026-12-15', 'alert': 'overdue', 'days': -8,
      },
    ];
    return _ok();
  }

  @override
  Future<Response<T>> put<T>(String path, {Object? body, Map<String, String>? headers}) async {
    saved = body as Map<String, dynamic>;
    this.headers = headers;
    return _ok();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

void main() {
  testWidgets('permits are listed, opened and saved', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(360, 800);
    addTearDown(t.view.reset);
    final api = FakeApi();
    await t.pumpWidget(ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(api),
        activeOrgIdProvider.overrideWith((_) => 'org-1'),
        savedPlansProvider.overrideWith((_) async => const []),
        projectsProvider.overrideWith((_) async => const []),
        selectedProjectIdProvider.overrideWith((_) => 'project-1'),
        permissionsProvider.overrideWith((_) async => {'drawing:create', 'drawing:read'}),
      ],
      child: MaterialApp(theme: buildCraftTheme(), home: const PermitsScreen()),
    ));
    await t.pumpAndSettle();
    await t.tap(find.text('List the permits needed'));
    await t.pumpAndSettle();
    expect(find.text('0 of 1 granted'), findsOneWidget);
    expect(find.text('8 days late'), findsOneWidget);
    await t.tap(find.text('8 days late'));
    await t.pumpAndSettle();
    await t.tap(find.text('Patta'));
    await t.tap(find.text('Granted'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Save'), 200, scrollable: find.byType(Scrollable).first);
    await t.ensureVisible(find.text('Save'));
    await t.pumpAndSettle();
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect(find.text('Enter the date it was granted.'), findsOneWidget);
    expect(api.saved, isNull);
    await t.scrollUntilVisible(find.text('Applied'), -200, scrollable: find.byType(Scrollable).first);
    await t.ensureVisible(find.text('Applied'));
    await t.pumpAndSettle();
    await t.tap(find.text('Applied'));
    await t.scrollUntilVisible(find.text('Save'), 200, scrollable: find.byType(Scrollable).first);
    await t.ensureVisible(find.text('Save'));
    await t.pumpAndSettle();
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect(api.saved, containsPair('status', 'applied'));
    expect(api.saved, containsPair('dueOn', '2026-12-15'));
    expect(api.saved!['documents'], [{'name': 'Patta', 'done': true}]);
    expect(api.headers, {'if-match': '3'});
    expect(t.takeException(), isNull);
  });

  test('permit notifications say what is wrong', () {
    final n = AppNotification.fromJson({'id': '1', 'type': 'permit.expiring', 'payload': {'title': 'Building permit', 'days': 30, 'projectName': 'Villa'}});
    expect(n.title, 'Building permit: runs out in 30 days (Villa)');
    expect(permitAlertText('expired', -1), 'ran out 1 day ago');
  });
}
