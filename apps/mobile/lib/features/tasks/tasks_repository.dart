import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class TaskItem {
  TaskItem(
      {required this.id,
      required this.title,
      required this.status,
      required this.version,
      this.priority = 'medium',
      this.due});
  final String priority;
  final DateTime? due;
  final String id;
  final String title;
  final String status;
  final int version;
  factory TaskItem.fromJson(Map<String, dynamic> j) => TaskItem(
        id: j['id'] as String,
        title: j['title'] as String,
        status: j['status'] as String,
        priority: j['priority'] as String? ?? 'medium',
        due: DateTime.tryParse(j['due_at']?.toString() ?? '')?.toLocal(),
        version: (j['version'] as num).toInt(),
      );
}

class TaskComment {
  TaskComment(
      {required this.id,
      required this.body,
      required this.createdBy,
      required this.createdAt,
      required this.editedAt});
  final String id;
  final String body;
  final String? createdBy;
  final String createdAt;
  final String? editedAt;
  factory TaskComment.fromJson(Map<String, dynamic> j) => TaskComment(
        id: j['id'] as String,
        body: (j['body'] ?? '') as String,
        createdBy: j['created_by'] as String?,
        createdAt: (j['created_at'] ?? '') as String,
        editedAt: j['edited_at'] as String?,
      );
}

class TasksRepository {
  TasksRepository(this._ref);
  final Ref _ref;

  Future<List<TaskItem>> mine() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/tasks/me');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(TaskItem.fromJson).toList();
  }

  Future<void> setStatus(TaskItem task, String status) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/tasks/${task.id}',
        body: {'status': status}, headers: {'if-match': '${task.version}'});
  }

  Future<List<TaskComment>> comments(String taskId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/tasks/$taskId/comments');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(TaskComment.fromJson).toList();
  }

  Future<void> addComment(String taskId, String body) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/tasks/$taskId/comments', body: {'body': body});
  }
}

final tasksRepositoryProvider = Provider((ref) => TasksRepository(ref));

final myTasksProvider = FutureProvider<List<TaskItem>>((ref) => ref.read(tasksRepositoryProvider).mine());

final taskCommentsProvider = FutureProvider.family<List<TaskComment>, String>(
    (ref, taskId) => ref.read(tasksRepositoryProvider).comments(taskId));
