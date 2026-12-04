import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/offline/offline_queue.dart';
import '../../core/selected_project.dart';

class Issue {
  Issue({required this.id, required this.title, required this.severity, required this.status, required this.version});
  final String id;
  final String title;
  final String severity;
  final String status;
  final int version;
  factory Issue.fromJson(Map<String, dynamic> j) => Issue(
        id: j['id'] as String,
        title: j['title'] as String,
        severity: (j['severity'] ?? 'medium') as String,
        status: j['status'] as String,
        version: (j['version'] as num).toInt(),
      );
}

class IssuesRepository {
  IssuesRepository(this._ref);
  final Ref _ref;

  Future<List<Issue>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/issues', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Issue.fromJson).toList();
  }

  Future<void> create({required String projectId, required String title, String? description, String? severity}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/issues', body: {
      'projectId': projectId,
      'title': title,
      if (description != null) 'description': description,
      if (severity != null) 'severity': severity,
    });
  }

  /// Offline-safe create: enqueue into the durable outbox and return the client
  /// op-id. Replayed with an idempotency key when a connection is available.
  Future<String> createQueued({required String projectId, required String title, String? description, String? severity}) {
    return _ref.read(offlineQueueProvider.notifier).enqueue(
          method: 'POST',
          path: '/issues',
          resourceType: 'issue',
          label: title,
          body: {
            'projectId': projectId,
            'title': title,
            if (description != null) 'description': description,
            if (severity != null) 'severity': severity,
          },
        );
  }

  Future<void> transition(Issue issue, String status, {String? correctiveAction}) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/issues/${issue.id}',
        body: {'status': status, if (correctiveAction != null) 'correctiveAction': correctiveAction},
        headers: {'if-match': '${issue.version}'});
  }
}

final issuesRepositoryProvider = Provider((ref) => IssuesRepository(ref));

final issuesProvider = FutureProvider<List<Issue>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Issue>[];
  return ref.read(issuesRepositoryProvider).list(projectId);
});
