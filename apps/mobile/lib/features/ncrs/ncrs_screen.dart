import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'ncrs_repository.dart';

const _next = {
  'open': ['in_progress', 'closed'],
  'in_progress': ['resolved', 'open', 'closed'],
  'resolved': ['verified', 'in_progress'],
  'verified': ['closed', 'in_progress'],
  'closed': ['in_progress'],
};
const _dispositions = ['rework', 'repair', 'use_as_is', 'scrap', 'reject'];

class NcrsScreen extends ConsumerWidget {
  const NcrsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ncrs = ref.watch(ncrsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('NCRs')),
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
            child: ncrs.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(ncrsProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.rule, title: 'No NCRs', message: 'No non-conformance reports on this project.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(ncrsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final n = list[i];
                      final nexts = _next[n.status] ?? const <String>[];
                      return AppCard(
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${n.number} · ${n.title}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 8),
                                  Wrap(spacing: 6, runSpacing: 6, children: [
                                    StatusPill(n.severity),
                                    StatusPill(n.status),
                                    if (n.disposition != null) StatusPill(n.disposition!, icon: Icons.gavel),
                                  ]),
                                ],
                              ),
                            ),
                            if (nexts.isNotEmpty)
                              PopupMenuButton<String>(
                                icon: const Icon(Icons.more_vert),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                onSelected: (s) => _move(context, ref, n, s),
                                itemBuilder: (_) => nexts.map((s) => PopupMenuItem(value: s, child: Text('→ ${s.replaceAll('_', ' ')}'))).toList(),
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

  Future<void> _move(BuildContext context, WidgetRef ref, Ncr n, String status) async {
    String? disposition;
    String? corrective;
    if (status == 'resolved') {
      disposition = await _choose(context, 'Disposition', _dispositions);
      if (disposition == null || !context.mounted) return;
      corrective = await _prompt(context, 'Corrective action');
      if (corrective == null || corrective.trim().isEmpty) return;
    }
    try {
      await ref.read(ncrsRepositoryProvider).update(n, status: status, disposition: disposition, correctiveAction: corrective?.trim());
      ref.invalidate(ncrsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _raiseDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final title = TextEditingController();
    final desc = TextEditingController();
    var severity = 'major';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          scrollable: true,
          title: const Text('Raise NCR'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: desc, decoration: const InputDecoration(labelText: 'Nonconformity'), maxLines: 3),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: severity,
              decoration: const InputDecoration(labelText: 'Severity'),
              items: const ['minor', 'major', 'critical'].map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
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
    if (ok != true || title.text.trim().isEmpty || desc.text.trim().isEmpty) return;
    try {
      await ref.read(ncrsRepositoryProvider).raise(projectId: projectId, title: title.text.trim(), description: desc.text.trim(), severity: severity);
      ref.invalidate(ncrsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}

Future<String?> _choose(BuildContext context, String title, List<String> options) {
  return showDialog<String>(
    context: context,
    builder: (ctx) => SimpleDialog(
      title: Text(title),
      children: options
          .map((o) => SimpleDialogOption(onPressed: () => Navigator.pop(ctx, o), child: Text(o.replaceAll('_', ' '))))
          .toList(),
    ),
  );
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
