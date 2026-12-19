import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'inspections_repository.dart';

class InspectionsScreen extends ConsumerWidget {
  const InspectionsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final inspections = ref.watch(inspectionsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Inspections')),
      floatingActionButton: projectId == null || !canUse(ref, 'inspection:create')
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, projectId),
              icon: const Icon(Icons.add),
              label: const Text('New'),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: inspections.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(inspectionsProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.fact_check_outlined, title: 'No inspections', message: 'No inspections on this project yet.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(inspectionsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final it = list[i];
                      return AppCard(
                        onTap: () => context.push('/inspections/${it.id}'),
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Container(
                              width: 44, height: 44,
                              decoration: BoxDecoration(color: statusColor(it.status).withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
                              child: Icon(Icons.fact_check_outlined, color: statusColor(it.status)),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(it.title.isEmpty ? '(untitled)' : it.title,
                                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                            ),
                            const SizedBox(width: 10),
                            StatusPill(it.status),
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

  Future<void> _createDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final templates = await ref.read(inspectionTemplatesProvider.future);
    if (!context.mounted) return;
    if (templates.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('No templates — create one on the web console first.')));
      return;
    }
    final title = TextEditingController();
    var templateId = templates.first.id;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          scrollable: true,
          title: const Text('New inspection'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: templateId,
              decoration: const InputDecoration(labelText: 'Template'),
              items: templates.map((t) => DropdownMenuItem(value: t.id, child: Text(t.name))).toList(),
              onChanged: (v) => setState(() => templateId = v ?? templateId),
            ),
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title (optional)')),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(inspectionsRepositoryProvider).create(
            projectId: projectId, templateId: templateId,
            title: title.text.trim().isEmpty ? null : title.text.trim(),
          );
      ref.invalidate(inspectionsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
