import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/api_client.dart';
import 'package:buildcraft_mobile/core/selected_project.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/org/active_org.dart';
import 'package:buildcraft_mobile/features/org/org_providers.dart';
import 'package:buildcraft_mobile/features/projects/projects_provider.dart';
import 'package:buildcraft_mobile/features/studio/investors_screen.dart';
import 'package:buildcraft_mobile/features/studio/project_screen.dart';
import 'package:buildcraft_mobile/features/studio/properties_screen.dart';
import 'package:buildcraft_mobile/features/studio/quote_checks_screen.dart';
import 'package:buildcraft_mobile/features/studio/vastu_screen.dart';
import 'package:buildcraft_mobile/features/studio/vendors_screen.dart';

typedef Json = Map<String, dynamic>;

class FakeApi implements ApiClient {
  FakeApi(this.answers);
  final Map<String, dynamic> answers;
  final sent = <(String, String, Object?, String?)>[];
  Response<T> _ok<T>(String path) => Response<T>(requestOptions: RequestOptions(), data: {'data': answers[path]} as T);
  @override
  Future<Response<T>> get<T>(String path, {Json? query}) async => _ok(path);
  @override
  Future<Response<T>> post<T>(String path, {Object? body, Map<String, String>? headers}) async {
    sent.add(('POST', path, body, null));
    return _ok(path);
  }

  @override
  Future<Response<T>> put<T>(String path, {Object? body, Map<String, String>? headers}) async {
    sent.add(('PUT', path, body, headers?['if-match']));
    return _ok(path);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

Future<FakeApi> show(WidgetTester t, Widget screen, Map<String, dynamic> answers, {Set<String> can = const {}}) async {
  t.view.devicePixelRatio = 1;
  t.view.physicalSize = const Size(360, 800);
  addTearDown(t.view.reset);
  final api = FakeApi(answers);
  await t.pumpWidget(ProviderScope(
    overrides: [
      apiClientProvider.overrideWithValue(api),
      activeOrgIdProvider.overrideWith((_) => 'org-1'),
      projectsProvider.overrideWith((_) async => const []),
      selectedProjectIdProvider.overrideWith((_) => 'p1'),
      permissionsProvider.overrideWith((_) async => can),
    ],
    child: MaterialApp(theme: buildCraftTheme(), home: screen),
  ));
  await t.pumpAndSettle();
  return api;
}

Future<void> press(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pumpAndSettle();
  await t.tap(f);
  await t.pumpAndSettle();
}

void main() {
  testWidgets('project overview shows progress and saves an update', (t) async {
    final api = await show(t, const ProjectScreen(), {
      '/projects/p1/summary': {
        'project': {'id': 'p1', 'name': 'ECR Residence'},
        'progress': {'percent': 64, 'phase': 'construction', 'status': 'on_track', 'note': 'Slab done'},
        'planPercent': 60, 'money': {'value': 7400000, 'received': 4200000},
        'activity': [{'kind': 'progress', 'at': '2026-12-20T05:00:00Z', 'detail': '64', 'by_name': 'Asha'}],
      },
    }, can: {'report:create'});
    expect(find.text('64% done'), findsOneWidget);
    expect(find.text('₹32 lakh still to come from the client.'), findsOneWidget);
    expect(find.text('Progress set to 64%'), findsOneWidget);
    expect(find.text('Investors'), findsNothing);
    await press(t, find.text('Update progress'));
    await press(t, find.text('Save progress'));
    expect(api.sent.single, isA<(String, String, Object?, String?)>().having((s) => s.$2, 'path', '/projects/p1/progress').having((s) => (s.$3! as Json)['percent'], 'percent', 64));
    expect(t.takeException(), isNull);
  });

  testWidgets('money is hidden from people who may not see it', (t) async {
    await show(t, const ProjectScreen(), {
      '/projects/p1/summary': {'project': {'id': 'p1'}, 'progress': null, 'planPercent': null, 'money': null, 'activity': []},
    });
    expect(find.text('Not started'), findsOneWidget);
    expect(find.text('Received'), findsNothing);
    expect(find.text('Update progress'), findsNothing);
  });

  testWidgets('vastu: tap the plan, choose a room, save', (t) async {
    final api = await show(t, const VastuScreen(), {
      '/vastu/reviews': [],
      '/vastu/guide': [{'key': 'kitchen', 'label': 'Kitchen', 'best': ['SE'], 'ok': ['NW'], 'why': 'Fire'}],
      '/vastu/check': [{'zone': 'C', 'verdict': 'avoid', 'text': 'Usually avoided in the centre.'}],
    }, can: {'drawing:create'});
    await press(t, find.text('New review'));
    await press(t, find.text('Look for the north arrow'));
    await press(t, find.text('East').last);
    expect(find.text('E'), findsOneWidget);
    await press(t, find.byType(AspectRatio).last);
    await press(t, find.text('Kitchen'));
    await t.pump(const Duration(milliseconds: 300));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Usually avoided in the centre.'), 150, scrollable: find.byType(Scrollable).first);
    await t.scrollUntilVisible(find.text('Save review'), 150, scrollable: find.byType(Scrollable).first);
    await press(t, find.text('Save review'));
    final saved = api.sent.last.$3! as Json;
    expect(saved['topDirection'], 'E');
    expect(saved['projectId'], 'p1');
    final room = (saved['rooms'] as List).single as Json;
    expect(room['kind'], 'kitchen');
    expect(room['x'], closeTo(.5, .05));
    expect(find.text('No reviews yet'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  test('the grid follows the direction at the top of the page', () {
    expect(vastuCells('N'), ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE']);
    expect(vastuCells('E'), ['NE', 'E', 'SE', 'N', 'C', 'S', 'NW', 'W', 'SW']);
  });

  testWidgets('a quotation check shows what to ask and can be rejected', (t) async {
    final api = await show(t, const QuoteChecksScreen(), {
      '/quote-checks': [
        {
          'id': 'q', 'title': 'Cement', 'vendor_name': 'Sri Traders', 'version': 2, 'decision': 'open', 'tax_pct': 18, 'stated_total': null, 'note': null,
          'lines': [{'description': 'OPC cement', 'unit': 'bag', 'quantity': 200, 'rate': 460, 'amount': 95000}],
          'result': {'findings': [{'kind': 'sum', 'line': 0, 'text': 'The sum is wrong.', 'amount': 3000}], 'subtotal': 95000, 'tax': 17100, 'total': 112100, 'compared': 1, 'saving': 12000},
        },
      ],
    }, can: {'rfq:quote'});
    await press(t, find.text('1 to ask'));
    expect(find.text('The sum is wrong.'), findsOneWidget);
    await t.scrollUntilVisible(find.text('Reject'), 150, scrollable: find.byType(Scrollable).first);
    await press(t, find.text('Reject'));
    final (method, path, body, version) = api.sent.single;
    expect((method, path, version), ('PUT', '/quote-checks/q', '2'));
    expect(body, containsPair('decision', 'rejected'));
    expect(body, containsPair('vendorName', 'Sri Traders'));
  });

  testWidgets('a vendor needs all four marks before a rating is sent', (t) async {
    final api = await show(t, const VendorsScreen(), {
      '/vendor-scores': [
        {'id': 'v', 'name': 'Steel Mart', 'phone': null, 'orders': 0, 'ordered_value': 0, 'received_pct': null, 'first_delivery_days': null, 'invited': 0, 'quoted': 0, 'won': 0, 'above_lowest_pct': null, 'rating': null},
      ],
      '/vendor-scores/v/ratings': [],
    }, can: {'grn:create'});
    await press(t, find.text('Steel Mart'));
    await press(t, find.text('Rate this vendor'));
    await press(t, find.text('Save rating'));
    expect(find.text('Choose one'), findsNWidgets(4));
    expect(api.sent, isEmpty);
    for (final m in ['Quality', 'On time', 'Price', 'Service']) {
      await press(t, find.text(m));
      await press(t, find.text('Good').last);
    }
    await press(t, find.text('Save rating'));
    expect(api.sent.single.$3, {'quality': 4, 'timing': 4, 'price': 4, 'service': 4, 'note': null});
  });

  testWidgets('an investor payment is recorded', (t) async {
    final api = await show(t, const InvestorsScreen(), {
      '/investors': [
        {
          'id': 'i', 'name': 'Meena', 'phone': null, 'email': null, 'note': null, 'version': 1,
          'investments': [{'id': 'n', 'project_id': 'p1', 'project_name': 'ECR', 'committed': 5000000, 'share_pct': 25, 'version': 1, 'paid_in': 2000000, 'paid_out': 0, 'entries': []}],
        },
      ],
    }, can: {'investor:manage'});
    expect(find.text('₹30 lakh'), findsOneWidget);
    await press(t, find.text('Meena'));
    await press(t, find.text('Record a payment'));
    await t.enterText(find.widgetWithText(TextFormField, 'Amount (₹)'), '5,00,000');
    await press(t, find.text('Save payment'));
    expect(api.sent.single.$2, '/investors/investments/n/entries');
    expect(api.sent.single.$3, allOf(containsPair('kind', 'paid_in'), containsPair('amount', 500000.0)));
  });

  testWidgets('ticking a paper keeps the rest of the property', (t) async {
    final row = {
      'id': 'r', 'title': 'Corner plot', 'kind': 'plot', 'stage': 'new', 'district': 'Chennai', 'village': 'Tambaram', 'survey_no': null, 'asking_price': 6000000, 'extent_sqm': 222.967296, 'lat': 12.9, 'lng': 80.1,
      'contact_name': null, 'contact_phone': null, 'link': null, 'next_step': 'Visit', 'next_on': '2020-01-01', 'papers': [{'name': 'Patta', 'done': false}], 'note': null, 'version': 4,
      'guideline_per_sqm': 1800 / 0.09290304, 'others_per_sqm': null, 'others': 0,
    };
    expect(priceNotes(row), ['₹2,500 a sq ft', '39% above the guideline value (₹1,800 a sq ft)']);
    final api = await show(t, const PropertiesScreen(), {'/properties': [row]});
    expect(find.text('Late'), findsOneWidget);
    await press(t, find.text('Corner plot'));
    await press(t, find.text('Patta'));
    final (_, path, body, version) = api.sent.single;
    expect((path, version), ('/properties/r', '4'));
    expect((body! as Json)['papers'], [{'name': 'Patta', 'done': true}]);
    expect(body, allOf(containsPair('lat', 12.9), containsPair('nextStep', 'Visit'), containsPair('title', 'Corner plot')));
    expect(t.takeException(), isNull);
  });
}
