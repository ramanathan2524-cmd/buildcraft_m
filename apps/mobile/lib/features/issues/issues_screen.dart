import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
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

    final canUpdate=canUse(ref, 'issue:update');
    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Issues / Snags')),
      floatingActionButton: projectId == null || !canUse(ref, 'issue:create')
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
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(issuesProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.verified, title: 'No open issues', message: 'Nothing has been raised on this project.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(issuesProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final it = list[i];
                      final nexts = _next[it.status] ?? const <String>[];
                      return AppCard(
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(it.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 8),
                                  Wrap(spacing: 6, children: [StatusPill(it.severity), StatusPill(it.status)]),
                                ],
                              ),
                            ),
                            if (nexts.isNotEmpty && canUpdate)
                              PopupMenuButton<String>(
                                icon: const Icon(Icons.more_vert),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                onSelected: (s) => _move(context, ref, it, s),
                                itemBuilder: (_) => nexts
                                    .map((s) => PopupMenuItem(value: s, child: Text('→ ${s.replaceAll('_', ' ')}')))
                                    .toList(),
                              ),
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
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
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
          scrollable: true,
          title: const Text('Raise issue'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: desc, decoration: const InputDecoration(labelText: 'Description')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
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
      content: TextField(controller: ctrl, autofocus: true, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
