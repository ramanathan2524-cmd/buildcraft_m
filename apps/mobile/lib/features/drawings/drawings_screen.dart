import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../common/project_picker.dart';
import 'drawings_repository.dart';

class DrawingsScreen extends ConsumerWidget {
  const DrawingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final drawings = ref.watch(drawingsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Drawing register')),
      floatingActionButton: projectId == null
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, projectId),
              icon: const Icon(Icons.add),
              label: const Text('Add'),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: drawings.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text('No drawings on this project.'));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(drawingsProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final d = list[i];
                      return ListTile(
                        leading: const Icon(Icons.architecture),
                        title: Text('${d.number} · ${d.title}'),
                        subtitle: Text(d.discipline),
                        trailing: Chip(label: Text(d.status)),
                        onTap: () => context.push('/drawings/${d.id}'),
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
    final number = TextEditingController();
    final title = TextEditingController();
    var discipline = 'architectural';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Add drawing'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: number, decoration: const InputDecoration(labelText: 'Number')),
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: discipline,
              decoration: const InputDecoration(labelText: 'Discipline'),
              items: const ['architectural', 'structural', 'mep', 'civil', 'other'].map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
              onChanged: (v) => setState(() => discipline = v ?? discipline),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add')),
          ],
        ),
      ),
    );
    if (ok != true || number.text.trim().isEmpty || title.text.trim().isEmpty) return;
    try {
      await ref.read(drawingsRepositoryProvider).create(projectId: projectId, number: number.text.trim(), title: title.text.trim(), discipline: discipline);
      ref.invalidate(drawingsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
    }
  }
}
