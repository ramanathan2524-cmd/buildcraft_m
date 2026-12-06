import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../projects/projects_provider.dart';
import 'transmittals_repository.dart';

/// Project-scoped transmittal register. Pick a project, see its transmittals,
/// create a new draft, and tap through to manage items and issue it.
class TransmittalsScreen extends ConsumerWidget {
  const TransmittalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final projects = ref.watch(projectsProvider);
    final selected = ref.watch(selectedTransmittalProjectProvider);
    final transmittals = ref.watch(transmittalsProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Transmittals')),
      floatingActionButton: selected == null
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, selected),
              icon: const Icon(Icons.add),
              label: const Text('New'),
            ),
      body: projects.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (projectList) {
          if (projectList.isEmpty) return const Center(child: Text('No projects available.'));
          // Default the selection to the first project.
          if (selected == null) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              ref.read(selectedTransmittalProjectProvider.notifier).state = projectList.first.id;
            });
          }
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(12),
                child: DropdownButtonFormField<String>(
                  initialValue: selected ?? projectList.first.id,
                  decoration: const InputDecoration(labelText: 'Project', border: OutlineInputBorder()),
                  items: projectList.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                  onChanged: (v) => ref.read(selectedTransmittalProjectProvider.notifier).state = v,
                ),
              ),
              Expanded(
                child: transmittals.when(
                  loading: () => const LoadingState(),
                  error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(transmittalsProvider)),
                  data: (list) {
                    if (list.isEmpty) {
                      return const EmptyState(icon: Icons.outgoing_mail, title: 'No transmittals', message: 'Create a transmittal to issue documents.');
                    }
                    return RefreshIndicator(
                      onRefresh: () async => ref.invalidate(transmittalsProvider),
                      child: ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: list.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (context, i) {
                          final t = list[i];
                          return AppCard(
                            onTap: () => context.push('/transmittals/${t.id}'),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('${t.number} · ${t.subject}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                      const SizedBox(height: 4),
                                      Text('To ${t.toParty} · ${_label(t.purpose)}', style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 10),
                                StatusPill(t.status),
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
          );
        },
      ),
    );
  }

  static String _label(String v) => v.replaceAll('_', ' ');

  Future<void> _createDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final subject = TextEditingController();
    final toParty = TextEditingController();
    var purpose = 'for_information';
    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('New transmittal'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
              TextField(controller: toParty, decoration: const InputDecoration(labelText: 'To (recipient)')),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: purpose,
                decoration: const InputDecoration(labelText: 'Purpose'),
                items: const [
                  DropdownMenuItem(value: 'for_construction', child: Text('For construction')),
                  DropdownMenuItem(value: 'for_approval', child: Text('For approval')),
                  DropdownMenuItem(value: 'for_review', child: Text('For review')),
                  DropdownMenuItem(value: 'for_information', child: Text('For information')),
                  DropdownMenuItem(value: 'for_record', child: Text('For record')),
                ],
                onChanged: (v) => setState(() => purpose = v ?? purpose),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (created != true || subject.text.trim().isEmpty || toParty.text.trim().isEmpty) return;
    try {
      await ref.read(transmittalsRepositoryProvider).create(
            projectId: projectId,
            subject: subject.text.trim(),
            toParty: toParty.text.trim(),
            purpose: purpose,
          );
      ref.invalidate(transmittalsProvider);
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
      }
    }
  }
}
