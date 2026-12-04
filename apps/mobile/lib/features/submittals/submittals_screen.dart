import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../common/project_picker.dart';
import 'submittals_repository.dart';

class SubmittalsScreen extends ConsumerWidget {
  const SubmittalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final submittals = ref.watch(submittalsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Submittals')),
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
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text('No submittals on this project.'));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(submittalsProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final s = list[i];
                      return ListTile(
                        title: Text('${s.number} · ${s.title}'),
                        subtitle: Text(s.submittalType.replaceAll('_', ' ')),
                        trailing: Chip(label: Text(s.status)),
                        onTap: () => context.push('/submittals/${s.id}'),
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
          title: const Text('New submittal'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: spec, decoration: const InputDecoration(labelText: 'Spec section')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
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
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
    }
  }
}
