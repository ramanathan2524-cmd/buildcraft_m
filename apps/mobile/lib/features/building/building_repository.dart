import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';
import '../org/active_org.dart';

const sqftInSqm = 0.09290304;
const ftInM = 0.3048;
const floorUses = {'homes': 'Homes', 'shops': 'Shops', 'parking': 'Parking', 'basement': 'Basement'};

typedef Json = Map<String, dynamic>;
double number(Object? v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;

class City {
  City(Json j) : key = j['key'] as String, name = j['name'] as String;
  final String key, name;
}

class SavedPlan {
  SavedPlan(this._j);
  final Json _j;
  String get id => _j['id'] as String;
  String get name => _j['name'] as String;
  Json get input => _j['input'] as Json;
  String? get drawingId => _j['drawing_id'] as String?;
  int get version => _j['version'] as int;
  double get total => number(_j['total']);
  String get verdict => _j['verdict'] as String? ?? 'ok';
  bool get drawingChanged => _j['design'] == 'changed';
}

class BuildingRepository {
  BuildingRepository(this._api);
  final ApiClient _api;

  Future<List<City>> cities() async =>
      [for (final c in (await _api.get<Json>('/building/cities')).data!['data'] as List) City(c as Json)];

  Future<List<SavedPlan>> plans(String projectId) async => [
        for (final p in (await _api.get<Json>('/building/plans', query: {'projectId': projectId})).data!['data'] as List) SavedPlan(p as Json)
      ];

  Future<Json> calculate(Json input) async => (await _api.post<Json>('/building/calculate', body: input)).data!['data'] as Json;

  /// Updates [plan], or creates a new one.
  Future<SavedPlan> save(String projectId, String name, Json input, {SavedPlan? plan}) async {
    final body = {'name': name, 'input': input, 'drawingId': plan?.drawingId};
    final res = plan == null
        ? await _api.post<Json>('/building/plans', body: {...body, 'projectId': projectId})
        : await _api.put<Json>('/building/plans/${plan.id}', body: body, headers: {'if-match': '${plan.version}'});
    return SavedPlan(res.data!['data'] as Json);
  }
}

final buildingRepositoryProvider = Provider((ref) => BuildingRepository(ref.watch(apiClientProvider)));

final citiesProvider = FutureProvider.autoDispose<List<City>>((ref) async {
  if (ref.watch(activeOrgIdProvider) == null) return const [];
  return ref.read(buildingRepositoryProvider).cities();
});

final savedPlansProvider = FutureProvider.autoDispose<List<SavedPlan>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (ref.watch(activeOrgIdProvider) == null || projectId == null) return const [];
  return ref.read(buildingRepositoryProvider).plans(projectId);
});
