import '../../core/env.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/supabase_client.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'tasks_repository.dart';

/// Discussion thread for a task. Any teammate who can see the task can comment
/// (gated on task:read server-side), so field workers can discuss their work.
class TaskCommentsScreen extends ConsumerStatefulWidget {
  const TaskCommentsScreen({super.key, required this.taskId, this.title});
  final String taskId;
  final String? title;

  @override
  ConsumerState<TaskCommentsScreen> createState() => _TaskCommentsScreenState();
}

class _TaskCommentsScreenState extends ConsumerState<TaskCommentsScreen> {
  final _composer = TextEditingController();
  bool _sending = false;

  @override
  void dispose() {
    _composer.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await ref.read(tasksRepositoryProvider).addComment(widget.taskId, text);
      _composer.clear();
      ref.invalidate(taskCommentsProvider(widget.taskId));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final comments = ref.watch(taskCommentsProvider(widget.taskId));
    final me = Env.configured ? supabase.auth.currentUser?.id : null;
    return Scaffold(
      appBar: WorkspaceBar(section:'Fieldwork', title: Text(widget.title ?? 'Task comments')),
      body: Column(
        children: [
          Expanded(
            child: comments.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(taskCommentsProvider(widget.taskId))),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    icon: Icons.forum_outlined,
                    title: 'No comments',
                    message: 'Start the discussion on this task.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(taskCommentsProvider(widget.taskId)),
                  child: ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final c = list[i];
                      final mine = me != null && c.createdBy == me;
                      return AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                StatusPill(mine ? 'you' : 'teammate',
                                    color: mine ? BrandColors.secondary : BrandColors.info,
                                    icon: Icons.person),
                                const Spacer(),
                                if (c.editedAt != null)
                                  const Text('edited', style: TextStyle(color: BrandColors.textMuted, fontSize: 11)),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(c.body, style: const TextStyle(fontSize: 15)),
                          ],
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _composer,
                      minLines: 1,
                      maxLines: 4,
                      decoration: const InputDecoration(hintText: 'Add a comment…', border: OutlineInputBorder()),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(onPressed: _sending ? null : _send, icon: const Icon(Icons.send)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
