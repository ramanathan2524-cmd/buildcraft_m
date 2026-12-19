import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../projects/projects_provider.dart';

class ProjectPicker extends ConsumerWidget {
  const ProjectPicker({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final projects = ref.watch(projectsProvider);
    final id = ref.watch(selectedProjectIdProvider);
    return Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
        child: projects.when(
            loading: () => const LinearProgressIndicator(),
            error: (_, __) => TextButton.icon(
                icon: const Icon(Icons.refresh),
                onPressed: () => ref.invalidate(projectsProvider),
                label: const Text('Retry loading projects')),
            data: (list) {
              if (list.isEmpty) return const Text('No assigned projects.');
              final current = list.where((p) => p.id == id).firstOrNull ?? list.first;
              if (current.id != id) {
                WidgetsBinding.instance.addPostFrameCallback((_) {
                  if (context.mounted && ref.read(selectedProjectIdProvider) == id) {
                    ref.read(selectedProjectIdProvider.notifier).state = current.id;
                  }
                });
              }
              return Material(
                  color: BrandColors.primary,
                  borderRadius: BorderRadius.circular(18),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () async {
                      final chosen = await showModalBottomSheet<String>(
                          context: context,
                          showDragHandle: true,
                          useSafeArea: true,
                          builder: (c) => SafeArea(
                                  child: ListView(shrinkWrap: true, children: [
                                const ListTile(title: Text('Select a project')),
                                for (final p in list)
                                  ListTile(
                                      leading: const Icon(Icons.apartment_rounded),
                                      title: Text(p.name),
                                      selected: p.id == current.id,
                                      trailing: p.id == current.id ? const Icon(Icons.check_circle) : null,
                                      onTap: () => Navigator.pop(c, p.id)),
                              ])));
                      if (context.mounted && chosen != null) {
                        ref.read(selectedProjectIdProvider.notifier).state = chosen;
                      }
                    },
                    child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
                        child: Row(children: [
                          const Icon(Icons.domain_rounded, color: BrandColors.accent),
                          const SizedBox(width: 12),
                          Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            const Text('PROJECT',
                                style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    letterSpacing: 1.4,
                                    color: Color(0xffB8D4C8))),
                            Text(current.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                    color: Colors.white, fontWeight: FontWeight.w700, fontSize: 16)),
                          ])),
                          const Icon(Icons.unfold_more_rounded, color: Colors.white)
                        ])),
                  ));
            }));
  }
}
