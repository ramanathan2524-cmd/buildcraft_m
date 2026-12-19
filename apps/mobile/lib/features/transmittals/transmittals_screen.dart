import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../org/org_providers.dart';
import '../../core/selected_project.dart';
import 'transmittals_repository.dart';

/// Project-scoped transmittal register. Pick a project, see its transmittals,
/// create a new draft, and tap through to manage items and issue it.
class TransmittalsScreen extends ConsumerWidget {
  const TransmittalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(selectedProjectIdProvider);
    final transmittals = ref.watch(transmittalsProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('Transmittals')),
      floatingActionButton: selected == null || !canUse(ref,'transmittal:create')
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, selected),
              icon: const Icon(Icons.add),
              label: const Text('New'),
            ),
      body:Column(children:[
            const ProjectPicker(),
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
      ]),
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
          scrollable: true,
          title: const Text('New transmittal'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
              TextField(controller: toParty, decoration: const InputDecoration(labelText: 'To (recipient)')),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                isExpanded: true,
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
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }
  }
}
