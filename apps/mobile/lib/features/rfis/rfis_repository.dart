import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Rfi {
  Rfi({required this.id, required this.number, required this.subject, required this.status, required this.priority, required this.answer, required this.version});
  final String id;
  final String number;
  final String subject;
  final String status;
  final String priority;
  final String? answer;
  final int version;
  factory Rfi.fromJson(Map<String, dynamic> j) => Rfi(
        id: j['id'] as String,
        number: j['number'] as String,
        subject: j['subject'] as String,
        status: j['status'] as String,
        priority: (j['priority'] ?? 'medium') as String,
        answer: j['answer'] as String?,
        version: (j['version'] as num).toInt(),
      );
}

class RfisRepository {
  RfisRepository(this._ref);
  final Ref _ref;

  Future<List<Rfi>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/rfis', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Rfi.fromJson).toList();
  }

  Future<void> raise({required String projectId, required String subject, required String question, String? priority}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfis', body: {
      'projectId': projectId,
      'subject': subject,
      'question': question,
      if (priority != null) 'priority': priority,
    });
  }

  Future<void> answer(Rfi rfi, String answer) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfis/${rfi.id}/answer', body: {'answer': answer}, headers: {'if-match': '${rfi.version}'});
  }

  Future<void> setStatus(Rfi rfi, String status) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/rfis/${rfi.id}', body: {'status': status}, headers: {'if-match': '${rfi.version}'});
  }
}

final rfisRepositoryProvider = Provider((ref) => RfisRepository(ref));

final rfisProvider = FutureProvider<List<Rfi>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Rfi>[];
  return ref.read(rfisRepositoryProvider).list(projectId);
});
