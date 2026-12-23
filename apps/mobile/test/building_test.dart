import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/api_client.dart';
import 'package:buildcraft_mobile/core/selected_project.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/building/building_repository.dart';
import 'package:buildcraft_mobile/features/building/building_screen.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';

class FakeApi implements ApiClient {
  Map<String, dynamic>? asked, saved;
  Response<T> _ok<T>(Object data) => Response<T>(requestOptions: RequestOptions(), data: {'data': data} as T);
  @override
  Future<Response<T>> post<T>(String path, {Object? body, Map<String, String>? headers}) async {
    if (path == '/building/plans') {
      saved = body as Map<String, dynamic>;
      return _ok(<String, dynamic>{'id': 'p1', 'name': saved!['name'], 'input': saved!['input'], 'version': 1});
    }
    expect(path, '/building/calculate');
    asked = body as Map<String, dynamic>;
    return _ok(<String, dynamic>{
      'rules': {
        'verdict': 'fix', 'authority': 'CMDA', 'notice': 'Confirm first.', 'siteChecks': ['Near a river'],
        'fsi': {'used': 1, 'normal': 2, 'maxFloorAreaSqm': 446},
        'checks': [
          {'key': 'parking', 'title': 'Parking', 'status': 'fix', 'detail': 'Needs 4 car spaces.', 'rule': 'Annexure IV'},
          {'key': 'road', 'title': 'Road width', 'status': 'ok', 'detail': 'Wide enough.', 'rule': 'Rule 35'},
        ],
      },
      'timeline': {
        'months': 2, 'suggestedMonths': 9, 'peak': {'month': 2, 'amount': 4000000},
        'work': [{'label': 'Foundation', 'from': 0, 'to': 1.2, 'amount': 7000000}],
        'payments': [
          {'month': 1, 'amount': 3500000, 'cumulative': 3500000, 'loan': 0},
          {'month': 2, 'amount': 4000000, 'cumulative': 7500000, 'loan': 2500000},
        ],
        'loan': {'amount': 2500000, 'emi': 22000, 'years': 20, 'ratePct': 9, 'interestWhileBuilding': 0, 'totalInterest': 1},
      },
      'finishes': {'basic': 6000000, 'standard': 7500000, 'premium': 9000000},
      'cost': {
        'total': 7500000, 'lowTotal': 6750000, 'highTotal': 8625000, 'perSqft': 3125, 'builtUpSqft': 2400,
        'buildingTotal': 7000000, 'extrasTotal': 0, 'chargesTotal': 500000,
        'lines': [
          {'group': 'building', 'label': 'Foundation', 'unit': 'sq ft', 'quantity': 2400, 'rate': 1, 'amount': 7000000},
          {'group': 'charges', 'label': 'Fee', 'unit': 'sq ft', 'quantity': 1, 'rate': 1, 'amount': 500000},
        ],
        'materials': [
          {'label': 'Cement', 'unit': 'bag', 'quantity': 960, 'rate': 400, 'amount': 384000}
        ],
        'notIncluded': ['Land'],
      },
    });
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

void main() {
  testWidgets('a design goes from sizes to cost, rules and a saved plan', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(360, 800);
    addTearDown(t.view.reset);
    final api = FakeApi();
    await t.pumpWidget(ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(api),
        citiesProvider.overrideWith((_) async => [City({'key': 'chennai', 'name': 'Chennai'})]),
        savedPlansProvider.overrideWith((_) async => const []),
        projectsProvider.overrideWith((_) async => const []),
        selectedProjectIdProvider.overrideWith((_) => 'project-1'),
        permissionsProvider.overrideWith((_) async => {'estimate:create'}),
      ],
      child: MaterialApp(theme: buildCraftTheme(), home: const BuildingScreen()),
    ));
    await t.pumpAndSettle();
    final work = find.text('Work out cost and rules');
    await t.scrollUntilVisible(work, 300, scrollable: find.byType(Scrollable).first);
    await t.pumpAndSettle();
    await t.tap(work);
    await t.pumpAndSettle();
    expect(api.asked!['plotAreaSqm'], closeTo(222.967, .01));
    expect(api.asked!['roadWidthM'], closeTo(9.144, .001));
    expect(api.asked!['floors'], hasLength(2));
    expect(api.asked!['homes'], 1);
    expect(find.text('₹75.00 lakh'), findsOneWidget);
    expect(find.text('Extras'), findsNothing);

    await t.tap(find.text('1 rule is not met'));
    await t.pumpAndSettle();
    expect(find.text('Needs 4 car spaces.'), findsOneWidget);
    await t.tap(find.text('Time'));
    await t.pumpAndSettle();
    expect(find.text('₹22,000'), findsOneWidget);
    await t.scrollUntilVisible(find.text('Month 1 to 2'), 150, scrollable: find.byType(Scrollable).first);
    await t.scrollUntilVisible(find.text('Materials'), -150, scrollable: find.byType(Scrollable).first);
    await t.pumpAndSettle();
    await t.tap(find.text('Materials'));
    await t.pumpAndSettle();
    expect(find.text('960 bags at ₹400'), findsOneWidget);

    await t.scrollUntilVisible(find.text('Save plan'), 200, scrollable: find.byType(Scrollable).first);
    await t.enterText(find.byType(TextField).last, 'My house');
    await t.tap(find.text('Save plan'));
    await t.pumpAndSettle();
    expect(api.saved, containsPair('name', 'My house'));
    expect(find.text('Plan saved.', skipOffstage: false), findsOneWidget);
    expect(t.takeException(), isNull);
  });
}
