import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'drawings_repository.dart';

class DrawingsScreen extends ConsumerStatefulWidget {
  const DrawingsScreen({super.key});

  @override
  ConsumerState<DrawingsScreen> createState() => _DrawingsState();
}

class _DrawingsState extends ConsumerState<DrawingsScreen> {
  String query = '';
  @override
  Widget build(BuildContext context) {
    final drawings = ref.watch(drawingsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section: 'Design studio', title: Text('Drawing register')),
      floatingActionButton: projectId == null || !canUse(ref, 'drawing:create')
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, projectId),
              icon: const Icon(Icons.add),
              label: const Text('Add'),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 2),
              child: TextField(
                decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search_rounded), hintText: 'Find a sheet, title or discipline'),
                onChanged: (value) => setState(() => query = value.trim().toLowerCase()),
              )),
          Expanded(
            child: drawings.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(drawingsProvider)),
              data: (all) {
                final list = all
                    .where((d) => '${d.number} ${d.discipline} ${d.title}'.toLowerCase().contains(query))
                    .toList();
                if (list.isEmpty && all.isNotEmpty) {
                  return const EmptyState(
                      icon: Icons.search_off,
                      title: 'No matching sheets',
                      message: 'Try another title, number or discipline.');
                }
                if (list.isEmpty) {
                  return const EmptyState(
                      icon: Icons.architecture,
                      title: 'No drawings',
                      message: 'The drawing register for this project is empty.');
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(drawingsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 104),
                    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                    physics: const AlwaysScrollableScrollPhysics(),
                    itemCount: list.length + 1,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      if (i == 0) {
                        return SectionHeader('Sheets · ${list.length}',
                            trailing: Text('${list.where((d) => d.currentRevisionId != null).length} approved',
                                style: const TextStyle(
                                    color: BrandColors.secondaryDark, fontWeight: FontWeight.w700)));
                      }
                      final d = list[i - 1];
                      final icon = switch (d.discipline) {
                        'architectural' => Icons.architecture_rounded,
                        'structural' => Icons.foundation_rounded,
                        'mep' => Icons.electrical_services_rounded,
                        'civil' => Icons.terrain_rounded,
                        _ => Icons.layers_outlined
                      };
                      return AppCard(
                          onTap: () => context.push('/drawings/${d.id}'),
                          child: Row(children: [
                            Container(
                                width: 48,
                                height: 64,
                                decoration: BoxDecoration(
                                    color: const Color(0xffE2F0E8), borderRadius: BorderRadius.circular(11)),
                                child: Icon(icon, color: BrandColors.secondaryDark)),
                            const SizedBox(width: 14),
                            Expanded(
                                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(d.number,
                                  style: const TextStyle(
                                      color: BrandColors.secondaryDark,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: .8)),
                              const SizedBox(height: 3),
                              Text(d.title, style: Theme.of(context).textTheme.titleMedium),
                              const SizedBox(height: 7),
                              Wrap(
                                  spacing: 10,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    Text(d.discipline == 'mep' ? 'MEP' : d.discipline,
                                        style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                    StatusPill(d.status)
                                  ]),
                            ])),
                            const Icon(Icons.chevron_right_rounded, color: BrandColors.textMuted),
                          ]));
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
          scrollable: true,
          title: const Text('Add drawing'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: number, decoration: const InputDecoration(labelText: 'Number')),
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: discipline,
              decoration: const InputDecoration(labelText: 'Discipline'),
              items: const ['architectural', 'structural', 'mep', 'civil', 'other']
                  .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                  .toList(),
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
      await ref.read(drawingsRepositoryProvider).create(
          projectId: projectId, number: number.text.trim(), title: title.text.trim(), discipline: discipline);
      ref.invalidate(drawingsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
