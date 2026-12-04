import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../common/project_picker.dart';
import 'issues_repository.dart';

const _next = {
  'open': ['in_progress', 'closed'],
  'in_progress': ['resolved', 'open', 'closed'],
  'resolved': ['verified', 'in_progress'],
  'verified': ['closed', 'in_progress'],
  'closed': ['in_progress'],
};

class IssuesScreen extends ConsumerWidget {
  const IssuesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final issues = ref.watch(issuesProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Issues / Snags')),
      floatingActionButton: projectId == null
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, projectId),
              icon: const Icon(Icons.add),
              label: const Text('Raise'),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: issues.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text('No issues on this project.'));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(issuesProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final it = list[i];
                      final nexts = _next[it.status] ?? const <String>[];
                      return ListTile(
                        title: Text(it.title),
                        subtitle: Text('${it.severity} · ${it.status}'),
                        trailing: nexts.isEmpty
                            ? null
                            : PopupMenuButton<String>(
                                onSelected: (s) => _move(context, ref, it, s),
                                itemBuilder: (_) => nexts.map((s) => PopupMenuItem(value: s, child: Text('→ ${s.replaceAll('_', ' ')}'))).toList(),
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

  Future<void> _move(BuildContext context, WidgetRef ref, Issue it, String status) async {
    String? corrective;
    if (status == 'resolved') {
      corrective = await _prompt(context, 'Corrective action');
      if (corrective == null || corrective.trim().isEmpty) return;
    }
    try {
      await ref.read(issuesRepositoryProvider).transition(it, status, correctiveAction: corrective);
      ref.invalidate(issuesProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
    }
  }

  Future<void> _createDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final title = TextEditingController();
    final desc = TextEditingController();
    var severity = 'medium';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Raise issue'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: desc, decoration: const InputDecoration(labelText: 'Description')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: severity,
              decoration: const InputDecoration(labelText: 'Severity'),
              items: const ['low', 'medium', 'high', 'critical'].map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
              onChanged: (v) => setState(() => severity = v ?? severity),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Raise')),
          ],
        ),
      ),
    );
    if (ok != true || title.text.trim().isEmpty) return;
    try {
      await ref.read(issuesRepositoryProvider).createQueued(
            projectId: projectId, title: title.text.trim(),
            description: desc.text.trim().isEmpty ? null : desc.text.trim(), severity: severity,
          );
      ref.invalidate(issuesProvider);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Queued — will sync when online')));
      }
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
      content: TextField(controller: ctrl, autofocus: true, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
