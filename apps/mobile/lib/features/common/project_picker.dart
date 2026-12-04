import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../projects/projects_provider.dart';

/// A project dropdown bound to [selectedProjectIdProvider]. Renders nothing until
/// projects load; defaults the selection to the first project. Drop it at the
/// top of a project-scoped screen's body.
class ProjectPicker extends ConsumerWidget {
  const ProjectPicker({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final projects = ref.watch(projectsProvider);
    return projects.when(
      loading: () => const LinearProgressIndicator(),
      error: (e, _) => Padding(padding: const EdgeInsets.all(12), child: Text('Failed to load projects: $e')),
      data: (list) {
        if (list.isEmpty) return const Padding(padding: EdgeInsets.all(12), child: Text('No projects available.'));
        final selected = ref.watch(selectedProjectIdProvider);
        if (selected == null || !list.any((p) => p.id == selected)) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            ref.read(selectedProjectIdProvider.notifier).state = list.first.id;
          });
        }
        return Padding(
          padding: const EdgeInsets.all(12),
          child: DropdownButtonFormField<String>(
            initialValue: list.any((p) => p.id == selected) ? selected : list.first.id,
            decoration: const InputDecoration(labelText: 'Project', border: OutlineInputBorder()),
            items: list.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
            onChanged: (v) => ref.read(selectedProjectIdProvider.notifier).state = v,
          ),
        );
      },
    );
  }
}
