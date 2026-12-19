import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'approvals_repository.dart';

/// The maker-checker approval inbox — items awaiting the current user's
/// decision. Approve or reject (with a note) on the go. Org-scoped, so no
/// project picker.
class ApprovalsScreen extends ConsumerWidget {
  const ApprovalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final inbox = ref.watch(approvalsInboxProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Approvals')),
      body: inbox.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(approvalsInboxProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.task_alt,
              title: 'Nothing to approve',
              message: 'Your approval inbox is clear.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(approvalsInboxProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final it = list[i];
                return AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              it.resourceType.replaceAll('_', ' '),
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                            ),
                          ),
                          if (it.amount != null) StatusPill('₹${it.amount}', color: BrandColors.secondary, icon: Icons.payments),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text('Workflow: ${it.workflowKey}',
                          style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                      const SizedBox(height: 14),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () => _act(context, ref, it, 'reject'),
                              icon: const Icon(Icons.close, color: BrandColors.danger),
                              label: const Text('Reject', style: TextStyle(color: BrandColors.danger)),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: FilledButton.icon(
                              onPressed: () => _act(context, ref, it, 'approve'),
                              icon: const Icon(Icons.check),
                              label: const Text('Approve'),
                            ),
                          ),
                        ],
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

  Future<void> _act(BuildContext context, WidgetRef ref, ApprovalItem it, String action) async {
    String? comment;
    if (action == 'reject') {
      comment = await _prompt(context, 'Reason for rejection');
      if (comment == null || comment.trim().isEmpty) return; // reject needs a reason
    }
    try {
      await ref.read(approvalsRepositoryProvider).act(it.id, action, comment: comment);
      ref.invalidate(approvalsInboxProvider);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(action == 'approve' ? 'Approved' : 'Rejected')),
        );
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }
  }
}

Future<String?> _prompt(BuildContext context, String label) {
  final ctrl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(label),
      content: TextField(controller: ctrl, autofocus: true, maxLines: 3, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Submit')),
      ],
    ),
  );
}
