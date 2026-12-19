import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'rfis_repository.dart';

class RfisScreen extends ConsumerWidget {
  const RfisScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final answer = canUse(ref, 'rfi:answer');
    final close = canUse(ref, 'rfi:update');
    final rfis = ref.watch(rfisProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('RFIs')),
      floatingActionButton: projectId == null || !canUse(ref, 'rfi:create')
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _raiseDialog(context, ref, projectId),
              icon: const Icon(Icons.add),
              label: const Text('Raise'),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: rfis.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(rfisProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.help_outline, title: 'No RFIs', message: 'No requests for information on this project yet.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(rfisProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final r = list[i];
                      return AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text('${r.number} · ${r.subject}',
                                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                ),
                                if (_actions(context, ref, r, answer, close) case final w?) w,
                              ],
                            ),
                            const SizedBox(height: 8),
                            Wrap(spacing: 6, children: [StatusPill(r.priority), StatusPill(r.status)]),
                            if (r.answer != null) ...[
                              const SizedBox(height: 10),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(10)),
                                child: Text('Answer: ${r.answer}', style: const TextStyle(fontSize: 13, color: BrandColors.textPrimary)),
                              ),
                            ],
                          ],
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget? _actions(BuildContext context, WidgetRef ref, Rfi r, bool answer, bool close) {
    final items = <PopupMenuEntry<String>>[];
    if (r.status == 'open' && answer) items.add(const PopupMenuItem(value: 'answer', child: Text('Answer')));
    if (r.status == 'answered' && close) items.add(const PopupMenuItem(value: 'close', child: Text('Close')));
    if (items.isEmpty) return null;
    return PopupMenuButton<String>(
      itemBuilder: (_) => items,
      onSelected: (a) async {
        try {
          if (a == 'answer') {
            final ans = await _prompt(context, 'Answer');
            if (ans == null || ans.trim().isEmpty) return;
            await ref.read(rfisRepositoryProvider).answer(r, ans.trim());
          } else if (a == 'close') {
            await ref.read(rfisRepositoryProvider).setStatus(r, 'closed');
          }
          ref.invalidate(rfisProvider);
        } catch (e) {
          if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
        }
      },
    );
  }

  Future<void> _raiseDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final subject = TextEditingController();
    final question = TextEditingController();
    var priority = 'medium';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          scrollable: true,
          title: const Text('Raise RFI'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
            TextField(controller: question, decoration: const InputDecoration(labelText: 'Question'), maxLines: 3),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: priority,
              decoration: const InputDecoration(labelText: 'Priority'),
              items: const ['low', 'medium', 'high'].map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
              onChanged: (v) => setState(() => priority = v ?? priority),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Raise')),
          ],
        ),
      ),
    );
    if (ok != true || subject.text.trim().isEmpty || question.text.trim().isEmpty) return;
    try {
      await ref.read(rfisRepositoryProvider).raise(projectId: projectId, subject: subject.text.trim(), question: question.text.trim(), priority: priority);
      ref.invalidate(rfisProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}

Future<String?> _prompt(BuildContext context, String label) {
  final ctrl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
          scrollable: true,
      title: Text(label),
      content: TextField(controller: ctrl, autofocus: true, maxLines: 3, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
