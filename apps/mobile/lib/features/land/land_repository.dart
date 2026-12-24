import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/api_client.dart';
import '../org/active_org.dart';
import '../org/org_providers.dart';

const _sqftInSqm = 0.09290304;
const _centInSqm = 40.468564224;
const _groundInSqm = 222.967296;
const unitNames = {'sqft': 'sq ft', 'sqm': 'sq m', 'cent': 'cent', 'ground': 'ground', 'acre': 'acre', 'hectare': 'hectare'};
const ownerTypes = {
  'private': 'Private', 'company': 'Company', 'government': 'Government', 'temple_trust': 'Temple or trust', 'unknown': 'Not known',
};

const landUses = {
  'residential': 'Residential', 'commercial': 'Commercial', 'industrial': 'Industrial',
  'agricultural': 'Agricultural', 'institutional': 'Institutional', 'other': 'Other',
};

String _n(num value, [int digits = 0]) => NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: digits).format(value);
String areaShort(double sqm) => '${_n(sqm / _sqftInSqm)} sq ft';
String areaLong(double sqm) => '${areaShort(sqm)}\n${_n(sqm / _centInSqm, 2)} cent, ${_n(sqm / _groundInSqm, 2)} ground';
String _short(double v) => NumberFormat('#,##0.##', 'en_IN').format(v);
String rupees(double v) => v >= 1e7
    ? '₹${_short(v / 1e7)} crore'
    : v >= 1e5
        ? '₹${_short(v / 1e5)} lakh'
        : '₹${_n(v)}';

class Plot {
  Plot(this._j);
  final Map<String, dynamic> _j;
  String? _s(String k) => _j[k] as String?;
  double? _d(String k) => _j[k] == null ? null : double.tryParse('${_j[k]}');

  String get id => _s('id')!;
  String get village => _s('village') ?? '';
  String get place => [_s('street'), village, if (_s('taluk') != village) _s('taluk'), _s('district')]
      .where((p) => p != null && p.isNotEmpty)
      .join(', ');
  String get survey => (_s('subdivision_no') ?? '').isEmpty ? _s('survey_no')! : '${_s('survey_no')}/${_s('subdivision_no')}';
  String get title => _s('label') ?? 'Survey $survey';
  String get owner => _j['owner_hidden'] == true ? 'Hidden. You need permission to see it.' : _s('owner_name') ?? 'Not recorded';
  String get ownerType => _s('owner_type') ?? 'unknown';
  String get patta => _s('patta_no') ?? 'Not recorded';
  String get landUse => _s('land_use') ?? 'other';
  double get extentSqm => _d('extent_sqm') ?? 0;
  double? get lat => _d('lat');
  double? get lng => _d('lng');
  Map<String, dynamic>? get geometry => (_j['geometry'] as Map?)?.cast<String, dynamic>();
  String get status => _s('record_status') ?? 'unverified';
  String get statusLabel => const {'verified': 'Verified', 'disputed': 'Disputed'}[status] ?? 'Not verified';
  String? get verifiedNote => _s('verification_ref');
  double? get value => _d('guideline_value');

  /// How the guideline value was reached, e.g. "₹1,000 per sq ft, set for the whole village from 1 Jan 2020".
  String? get valueBasis {
    final rate = _d('guideline_rate');
    if (rate == null) return null;
    final match = const {'survey': 'this survey number', 'street': 'this street'}[_s('guideline_match')] ?? 'the whole village';
    final from = DateTime.tryParse(_s('guideline_from') ?? '');
    return '₹${_n(rate)} per ${unitNames[_s('guideline_unit')] ?? _s('guideline_unit')}, set for $match'
        '${from == null ? '' : ' from ${DateFormat('d MMM yyyy').format(from)}'}. Source: ${_s('guideline_source') ?? 'not given'}';
  }

  /// South-west and north-east corners as [lng, lat] pairs.
  ({List<double> sw, List<double> ne})? get bounds {
    final polygons = geometry?['coordinates'] as List?;
    if (polygons == null) return null;
    var w = 180.0, s = 90.0, e = -180.0, n = -90.0;
    for (final polygon in polygons) {
      for (final c in (polygon as List).first as List) {
        final x = (c[0] as num).toDouble(), y = (c[1] as num).toDouble();
        if (x < w) w = x;
        if (x > e) e = x;
        if (y < s) s = y;
        if (y > n) n = y;
      }
    }
    return (sw: [w, s], ne: [e, n]);
  }
}

/// GeoJSON for the map: outlines and points, with the colour as a property.
Map<String, dynamic> plotFeatures(List<Plot> plots, String Function(Plot) colour, {required bool points}) => {
      'type': 'FeatureCollection',
      'features': [
        for (final p in plots)
          if (points ? p.lat != null && p.lng != null : p.geometry != null)
            {
              'type': 'Feature',
              'id': p.id,
              'properties': {'id': p.id, 'colour': colour(p), 'label': p.survey, 'drawn': p.geometry != null},
              'geometry': points ? {'type': 'Point', 'coordinates': [p.lng, p.lat]} : p.geometry,
            }
      ],
    };

final plotsProvider = FutureProvider.autoDispose.family<List<Plot>, String>((ref, query) async {
  if (ref.watch(activeOrgIdProvider) == null) return const [];
  final res = await ref
      .read(apiClientProvider)
      .get<Map<String, dynamic>>('/land/parcels', query: query.isEmpty ? null : {'q': query});
  return [for (final p in res.data!['data']['parcels'] as List) Plot((p as Map).cast<String, dynamic>())];
});

class LandRepository {
  LandRepository(this._api);
  final ApiClient _api;

  Future<Plot> create(Map<String, dynamic> input) async =>
      Plot((await _api.post<Map<String, dynamic>>('/land/parcels', body: input)).data!['data'] as Map<String, dynamic>);

  Future<Map<String, dynamic>> feasibility(String id, Map<String, String> query) async =>
      (await _api.get<Map<String, dynamic>>('/land/parcels/$id/feasibility', query: query)).data!['data'] as Map<String, dynamic>;
}

final landRepositoryProvider = Provider((ref) => LandRepository(ref.watch(apiClientProvider)));

/// Hides buttons the person cannot use. The API checks again.
final landAccessProvider = Provider.autoDispose
    .family<bool, String>((ref, permission) => ref.watch(permissionsProvider).valueOrNull?.contains(permission) ?? false);
