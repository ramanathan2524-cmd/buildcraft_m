import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'submittals_repository.dart';

class SubmittalsScreen extends ConsumerWidget {
  const SubmittalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final submittals = ref.watch(submittalsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('Submittals')),
      floatingActionButton: projectId == null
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
            child: submittals.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(submittalsProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.upload_file, title: 'No submittals', message: 'No submittals on this project yet.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(submittalsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final s = list[i];
                      return AppCard(
                        onTap: () => context.push('/submittals/${s.id}'),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${s.number} · ${s.title}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 6),
                                  Text(s.submittalType.replaceAll('_', ' '), style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            StatusPill(s.status),
                            const SizedBox(width: 4),
                            const Icon(Icons.chevron_right, color: BrandColors.textMuted),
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
    final title = TextEditingController();
    final spec = TextEditingController();
    var type = 'shop_drawing';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          scrollable: true,
          title: const Text('New submittal'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: spec, decoration: const InputDecoration(labelText: 'Spec section')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: type,
              decoration: const InputDecoration(labelText: 'Type'),
              items: const [
                DropdownMenuItem(value: 'shop_drawing', child: Text('Shop drawing')),
                DropdownMenuItem(value: 'product_data', child: Text('Product data')),
                DropdownMenuItem(value: 'samples', child: Text('Samples')),
                DropdownMenuItem(value: 'mockup', child: Text('Mock-up')),
                DropdownMenuItem(value: 'other', child: Text('Other')),
              ],
              onChanged: (v) => setState(() => type = v ?? type),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (ok != true || title.text.trim().isEmpty) return;
    try {
      await ref.read(submittalsRepositoryProvider).create(
            projectId: projectId, title: title.text.trim(),
            specSection: spec.text.trim().isEmpty ? null : spec.text.trim(), submittalType: type,
          );
      ref.invalidate(submittalsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
