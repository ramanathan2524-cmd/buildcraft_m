import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Ncr {
  Ncr({required this.id, required this.number, required this.title, required this.severity, required this.status, required this.disposition, required this.version});
  final String id;
  final String number;
  final String title;
  final String severity;
  final String status;
  final String? disposition;
  final int version;
  factory Ncr.fromJson(Map<String, dynamic> j) => Ncr(
        id: j['id'] as String,
        number: j['number'] as String,
        title: j['title'] as String,
        severity: (j['severity'] ?? 'major') as String,
        status: j['status'] as String,
        disposition: j['disposition'] as String?,
        version: (j['version'] as num).toInt(),
      );
}

class NcrsRepository {
  NcrsRepository(this._ref);
  final Ref _ref;

  Future<List<Ncr>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/ncrs', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Ncr.fromJson).toList();
  }

  Future<void> raise({required String projectId, required String title, required String description, String? severity, String? source}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/ncrs', body: {
      'projectId': projectId,
      'title': title,
      'description': description,
      if (severity != null) 'severity': severity,
      if (source != null) 'source': source,
    });
  }

  Future<void> update(Ncr ncr, {String? status, String? disposition, String? correctiveAction, String? rootCause}) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/ncrs/${ncr.id}', body: {
      if (status != null) 'status': status,
      if (disposition != null) 'disposition': disposition,
      if (correctiveAction != null) 'correctiveAction': correctiveAction,
      if (rootCause != null) 'rootCause': rootCause,
    }, headers: {'if-match': '${ncr.version}'});
  }
}

final ncrsRepositoryProvider = Provider((ref) => NcrsRepository(ref));

final ncrsProvider = FutureProvider<List<Ncr>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Ncr>[];
  return ref.read(ncrsRepositoryProvider).list(projectId);
});
