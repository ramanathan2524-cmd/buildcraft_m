import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'tasks_repository.dart';

const _next = {
  'open': ['in_progress', 'blocked'],
  'in_progress': ['done', 'blocked'],
  'blocked': ['in_progress'],
  'done': ['verified'],
};

class TasksScreen extends ConsumerWidget {
  const TasksScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tasks = ref.watch(myTasksProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('My Tasks')),
      body: tasks.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (list) {
          if (list.isEmpty) return const Center(child: Text('No tasks assigned to you.'));
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(myTasksProvider),
            child: ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, __) => const Divider(height: 1),
              itemBuilder: (context, i) {
                final t = list[i];
                final nexts = _next[t.status] ?? const <String>[];
                return ListTile(
                  title: Text(t.title),
                  subtitle: Text(t.status),
                  trailing: nexts.isEmpty
                      ? null
                      : PopupMenuButton<String>(
                          onSelected: (s) async {
                            try {
                              await ref.read(tasksRepositoryProvider).setStatus(t, s);
                              ref.invalidate(myTasksProvider);
                            } catch (e) {
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
                              }
                            }
                          },
                          itemBuilder: (_) => nexts.map((s) => PopupMenuItem(value: s, child: Text('→ $s'))).toList(),
                          child: const Padding(padding: EdgeInsets.all(8), child: Icon(Icons.more_vert)),
                        ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
