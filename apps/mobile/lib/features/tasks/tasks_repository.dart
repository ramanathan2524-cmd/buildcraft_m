import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class TaskItem {
  TaskItem({required this.id, required this.title, required this.status, required this.version});
  final String id;
  final String title;
  final String status;
  final int version;
  factory TaskItem.fromJson(Map<String, dynamic> j) => TaskItem(
        id: j['id'] as String,
        title: j['title'] as String,
        status: j['status'] as String,
        version: (j['version'] as num).toInt(),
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
}

final tasksRepositoryProvider = Provider((ref) => TasksRepository(ref));

final myTasksProvider = FutureProvider<List<TaskItem>>((ref) => ref.read(tasksRepositoryProvider).mine());
