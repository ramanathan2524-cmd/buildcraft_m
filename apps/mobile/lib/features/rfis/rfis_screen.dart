import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../common/project_picker.dart';
import 'rfis_repository.dart';

class RfisScreen extends ConsumerWidget {
  const RfisScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rfis = ref.watch(rfisProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('RFIs')),
      floatingActionButton: projectId == null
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
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text('No RFIs on this project.'));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(rfisProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final r = list[i];
                      return ListTile(
                        title: Text('${r.number} · ${r.subject}'),
                        subtitle: Text('${r.priority} · ${r.status}${r.answer != null ? '\nA: ${r.answer}' : ''}'),
                        isThreeLine: r.answer != null,
                        trailing: _actions(context, ref, r),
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

  Widget? _actions(BuildContext context, WidgetRef ref, Rfi r) {
    final items = <PopupMenuEntry<String>>[];
    if (r.status == 'open') items.add(const PopupMenuItem(value: 'answer', child: Text('Answer')));
    if (r.status == 'answered') items.add(const PopupMenuItem(value: 'close', child: Text('Close')));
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
          if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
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
          title: const Text('Raise RFI'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
            TextField(controller: question, decoration: const InputDecoration(labelText: 'Question'), maxLines: 3),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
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
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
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
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
