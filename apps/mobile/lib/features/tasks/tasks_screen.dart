import 'package:intl/intl.dart';
import '../org/org_providers.dart';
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

class TasksScreen extends ConsumerStatefulWidget {
  const TasksScreen({super.key});

  @override
  ConsumerState<TasksScreen> createState() => _TasksState();
}

class _TasksState extends ConsumerState<TasksScreen> {
  String filter = 'All';
  bool done(TaskItem t) => const {'done', 'verified', 'cancelled', 'canceled'}.contains(t.status);
  @override
  Widget build(BuildContext context) {
    final tasks = ref.watch(myTasksProvider);
    final canUpdate = canUse(ref, 'task:update');
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Fieldwork', title: Text('My Tasks')),
      body: tasks.when(
        loading: () => const LoadingState(label: 'Loading your tasks…'),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(myTasksProvider)),
        data: (all) {
          final completed = all.where(done).length;
          final list = all
              .where((t) => switch (filter) {
                    'Active' => !done(t),
                    'Blocked' => t.status == 'blocked',
                    'Completed' => done(t),
                    _ => true
                  })
              .toList();
          if (all.isEmpty) {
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
              physics: const AlwaysScrollableScrollPhysics(),
              itemCount: list.length + 1,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                if (i == 0) {
                  return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Container(
                        padding: const EdgeInsets.all(21),
                        decoration:
                            BoxDecoration(gradient: brandGradient, borderRadius: BorderRadius.circular(22)),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Text('ACROSS PROJECTS',
                              style: TextStyle(
                                  color: BrandColors.accent,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.4,
                                  fontSize: 11)),
                          const SizedBox(height: 8),
                          Text('${all.length - completed} active',
                              style: Theme.of(context).textTheme.headlineMedium?.copyWith(color: Colors.white)),
                          const SizedBox(height: 16),
                          LinearProgressIndicator(
                              value: completed / all.length,
                              minHeight: 6,
                              borderRadius: BorderRadius.circular(8),
                              color: BrandColors.accent,
                              backgroundColor: Colors.white24),
                          const SizedBox(height: 8),
                          Text('$completed of ${all.length} completed',
                              style: const TextStyle(color: Colors.white)),
                        ])),
                    const SizedBox(height: 12),
                    SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(children: [
                          for (final tab in ['All', 'Active', 'Blocked', 'Completed'])
                            Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: ChoiceChip(
                                    label: Text(tab),
                                    selected: filter == tab,
                                    showCheckmark: false,
                                    onSelected: (_) => setState(() => filter = tab)))
                        ])),
                    if (list.isEmpty) const EmptyState(icon: Icons.task_alt, title: 'No tasks in this view'),
                  ]);
                }
                final t = list[i - 1];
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
                            Wrap(spacing: 6, runSpacing: 5, children: [
                              StatusPill(t.status),
                              if (t.priority == 'urgent' || t.priority == 'high')
                                StatusPill(t.priority, icon: Icons.flag_outlined)
                            ]),
                            if (t.due != null)
                              Padding(
                                  padding: const EdgeInsets.only(top: 8),
                                  child: Text('Due ${DateFormat.yMMMd().format(t.due!)}',
                                      style: TextStyle(
                                          fontSize: 12,
                                          color: !done(t) && t.due!.isBefore(DateTime.now())
                                              ? BrandColors.danger
                                              : BrandColors.textMuted))),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: 'Comments',
                        onPressed: () => context.push('/tasks/${t.id}/comments', extra: t.title),
                        icon: const Icon(Icons.forum_outlined, color: BrandColors.textMuted),
                      ),
                      if (nexts.isNotEmpty && canUpdate)
                        PopupMenuButton<String>(
                          tooltip: 'Advance',
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          onSelected: (s) async {
                            try {
                              await ref.read(tasksRepositoryProvider).setStatus(t, s);
                              ref.invalidate(myTasksProvider);
                            } catch (e) {
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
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
                          icon: const Icon(Icons.more_vert_rounded),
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
