import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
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
        loading: () => const LoadingState(label: 'Loading your tasks…'),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(myTasksProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.task_alt,
              title: 'All clear',
              message: 'No tasks are assigned to you right now.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(myTasksProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final t = list[i];
                final nexts = _next[t.status] ?? const <String>[];
                return AppCard(
                  onTap: () => context.push('/tasks/${t.id}/comments', extra: t.title),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(t.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 8),
                            StatusPill(t.status),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: 'Comments',
                        onPressed: () => context.push('/tasks/${t.id}/comments', extra: t.title),
                        icon: const Icon(Icons.forum_outlined, color: BrandColors.textMuted),
                      ),
                      if (nexts.isNotEmpty)
                        PopupMenuButton<String>(
                          tooltip: 'Advance',
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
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
                          itemBuilder: (_) => nexts
                              .map((s) => PopupMenuItem(
                                    value: s,
                                    child: Row(
                                      children: [
                                        Icon(Icons.arrow_forward, size: 16, color: statusColor(s)),
                                        const SizedBox(width: 8),
                                        Text(s.replaceAll('_', ' ')),
                                      ],
                                    ),
                                  ))
                              .toList(),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: BrandColors.surfaceMuted,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text('Advance', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: BrandColors.primary)),
                                SizedBox(width: 4),
                                Icon(Icons.expand_more, size: 18, color: BrandColors.primary),
                              ],
                            ),
                          ),
                        ),
                    ],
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
