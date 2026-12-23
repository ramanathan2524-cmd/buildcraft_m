import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';
import '../org/active_org.dart';

const permitStages = {'before': 'Before work starts', 'during': 'While building', 'finish': 'When the building is finished'};
const permitStatuses = {'todo': 'To do', 'applied': 'Applied', 'granted': 'Granted', 'rejected': 'Rejected', 'not_needed': 'Not needed'};

String shortDay(String d) => DateFormat('d MMM y').format(DateTime.parse(d));

/// "8 days late", "runs out in 3 months", or null when nothing needs attention.
String? permitAlertText(String? alert, int days) {
  final d = days.abs();
  final span = d > 60 ? '${(d / 30).round()} months' : '$d day${d == 1 ? '' : 's'}';
  return switch (alert) {
    'overdue' => '$span late',
    'due_soon' => d == 0 ? 'due today' : 'due in $span',
    'expired' => 'ran out $span ago',
    'expiring' => d == 0 ? 'runs out today' : 'runs out in $span',
    _ => null,
  };
}

class Permit {
  Permit(this._j);
  final Map<String, dynamic> _j;
  String get id => _j['id'] as String;
  String? get key => _j['key'] as String?;
  String get stage => _j['stage'] as String;
  String get title => _j['title'] as String;
  String get authority => _j['authority'] as String? ?? '';
  String get why => _j['why'] as String? ?? '';
  bool get certain => _j['certain'] as bool? ?? true;
  String get status => _j['status'] as String;
  int get version => _j['version'] as int;
  String? get referenceNo => _j['reference_no'] as String?;
  String? get dueOn => _j['due_on'] as String?;
  String? get appliedOn => _j['applied_on'] as String?;
  String? get grantedOn => _j['granted_on'] as String?;
  String? get expiresOn => _j['expires_on'] as String?;
  num? get fee => _j['fee'] as num?;
  String? get note => _j['note'] as String?;
  String? get alertText => permitAlertText(_j['alert'] as String?, _j['days'] as int? ?? 0);
  bool get late => const ['overdue', 'expired'].contains(_j['alert']);
  List<(String, bool)> get documents => [for (final d in _j['documents'] as List) (d['name'] as String, d['done'] as bool)];
}

/// Every change returns the project's full, fresh list.
class PermitsRepository {
  PermitsRepository(this._api);
  final ApiClient _api;
  List<Permit> _read(dynamic data) => [for (final p in (data as Map)['data'] as List) Permit(p as Map<String, dynamic>)];

  Future<List<Permit>> list(String projectId) async =>
      _read((await _api.get<Map<String, dynamic>>('/permits', query: {'projectId': projectId})).data);
  Future<List<Permit>> start(String projectId, String? planId) async =>
      _read((await _api.post<Map<String, dynamic>>('/permits/start', body: {'projectId': projectId, 'planId': planId})).data);
  Future<List<Permit>> save(Permit p, Map<String, dynamic> change) async =>
      _read((await _api.put<Map<String, dynamic>>('/permits/${p.id}', body: change, headers: {'if-match': '${p.version}'})).data);
}

final permitsRepositoryProvider = Provider((ref) => PermitsRepository(ref.watch(apiClientProvider)));

final permitsProvider = FutureProvider.autoDispose<List<Permit>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (ref.watch(activeOrgIdProvider) == null || projectId == null) return const [];
  return ref.read(permitsRepositoryProvider).list(projectId);
});
