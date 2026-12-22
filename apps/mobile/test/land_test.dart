import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/land/land_repository.dart';
import 'package:buildcraft_mobile/features/land/land_screen.dart';

Plot plot(String id, {double at = 80.2, bool drawn = true, Map<String, dynamic> extra = const {}}) => Plot({
      'id': id, 'label': null, 'district': 'Chennai', 'taluk': 'Velachery', 'village': 'Velachery', 'survey_no': id, 'subdivision_no': '2A',
      'owner_name': 'Test Owner', 'owner_type': 'private', 'land_use': 'residential', 'extent_sqm': 222.967296, 'lat': 13.0005, 'lng': at + .0005,
      'geometry': drawn ? {'type': 'MultiPolygon', 'coordinates': [[[[at, 13], [at + .001, 13], [at + .001, 13.001], [at, 13.001], [at, 13]]]]} : null,
      'guideline_value': '2400000', 'guideline_rate': '1000', 'guideline_unit': 'sqft', 'guideline_match': 'village', 'guideline_from': '2024-07-01', 'guideline_source': 'Test',
      ...extra,
    });

void main() {
  test('area and value use Indian units', () {
    expect(areaLong(222.967296), '2,400 sq ft\n5.51 cent, 1.00 ground');
    expect(rupees(2400000), '₹24.00 lakh');
    expect(rupees(25000000), '₹2.50 crore');
    expect(rupees(99999), '₹99,999');
  });

  test('a tap finds the outline, or the nearest dot', () {
    final a = plot('1'), b = plot('2', at: 80.3, drawn: false);
    expect(plotAt([a, b], 13.0002, 80.2002, 17), a);
    expect(plotAt([a, b], 13.0005, 80.3006, 17), b);
    expect(plotAt([a, b], 13.0005, 80.3100, 17), isNull);
    expect(plotAt([a, b], 13.0005, 80.3100, 10), b);
    expect(plotFeatures([a, b], (_) => '#fff', points: false)['features'], hasLength(1));
    expect(plotFeatures([a, b], (_) => '#fff', points: true)['features'], hasLength(2));
  });

  testWidgets('plot details show owner, value and its basis; hidden owners stay hidden', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(360, 800);
    addTearDown(t.view.reset);
    await t.pumpWidget(ProviderScope(
      overrides: [
        plotsProvider.overrideWith((ref, q) async => [plot('101'), plot('102', extra: {'owner_name': null, 'owner_hidden': true, 'guideline_value': null, 'guideline_rate': null})])
      ],
      child: MaterialApp(theme: buildCraftTheme(), home: LandScreen(mapBuilder: (_) => const ColoredBox(color: Colors.grey))),
    ));
    await t.pumpAndSettle();
    await t.tap(find.text('Survey 101/2A'));
    await t.pumpAndSettle();
    expect(find.text('Test Owner'), findsOneWidget);
    expect(find.text('₹1,000 per sq ft, set for the whole village from 1 Jul 2024. Source: Test'), findsOneWidget);
    await t.tapAt(const Offset(10, 10));
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('Survey 102/2A'));
    await t.pumpAndSettle();
    await t.tap(find.text('Survey 102/2A'));
    await t.pumpAndSettle();
    expect(find.textContaining('Hidden.'), findsOneWidget);
    expect(find.text('Not recorded'), findsWidgets);
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox());
  });
}
