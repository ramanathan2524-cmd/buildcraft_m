import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../projects/projects_provider.dart';
import 'equipment_repository.dart';

const _logTypes = ['usage', 'maintenance', 'breakdown', 'transfer'];

/// Detail view for one piece of equipment: current state, the transitions it
/// permits, its usage/maintenance log, and a form to add a log entry. All state
/// changes are If-Match guarded by the service; we refetch after each.
class EquipmentDetailScreen extends ConsumerWidget {
  const EquipmentDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(equipmentDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Equipment')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(equipmentDetailProvider(id))),
        data: (d) {
          final e = d.equipment;
          final hasRate = double.tryParse(e.dailyRate) != null && double.parse(e.dailyRate) > 0;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(equipmentDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: '${e.code} · ${e.name}',
                  status: e.status,
                  chips: [
                    StatusPill(_label(e.category), icon: Icons.category_outlined, color: BrandColors.textMuted),
                    StatusPill(e.ownership, icon: Icons.badge_outlined, color: BrandColors.textMuted),
                  ],
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (hasRate) MetaRow('Daily rate', e.dailyRate),
                      if (e.notes != null && e.notes!.isNotEmpty) MetaRow('Notes', e.notes!),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Wrap(spacing: 8, runSpacing: 8, children: _actionsFor(context, ref, e)),
                const SizedBox(height: 20),
                SectionHeader('Logs', trailing: TextButton.icon(
                  onPressed: () => _addLogDialog(context, ref, e.id),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Add log'),
                )),
                if (d.logs.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('No logs yet.', style: TextStyle(color: BrandColors.textMuted)))
                else
                  for (final l in d.logs)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: AppCard(
                        padding: const EdgeInsets.all(12),
                        child: Row(
                          children: [
                            Container(
                              width: 36, height: 36,
                              decoration: BoxDecoration(color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(10)),
                              child: const Icon(Icons.history, size: 18, color: BrandColors.secondary),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${_label(l.logType)} · ${l.logDate}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                  if ([
                                    if (double.tryParse(l.hours) != null && double.parse(l.hours) > 0) '${l.hours} h',
                                    if (double.tryParse(l.cost) != null && double.parse(l.cost) > 0) 'cost ${l.cost}',
                                    if (l.note != null && l.note!.isNotEmpty) l.note!,
                                  ].isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(top: 2),
                                      child: Text([
                                        if (double.tryParse(l.hours) != null && double.parse(l.hours) > 0) '${l.hours} h',
                                        if (double.tryParse(l.cost) != null && double.parse(l.cost) > 0) 'cost ${l.cost}',
                                        if (l.note != null && l.note!.isNotEmpty) l.note!,
                                      ].join(' · '), style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
              ],
            ),
          );
        },
      ),
    );
  }

  static String _label(String v) => v.replaceAll('_', ' ');

  List<Widget> _actionsFor(BuildContext context, WidgetRef ref, Equipment e) {
    switch (e.status) {
      case 'available':
        return [
          FilledButton(onPressed: () => _assign(context, ref, e), child: const Text('Assign to project')),
          OutlinedButton(onPressed: () => _run(context, ref, e, 'maintenance'), child: const Text('To maintenance')),
          OutlinedButton(onPressed: () => _run(context, ref, e, 'retire'), child: const Text('Retire')),
        ];
      case 'assigned':
        return [
          FilledButton(onPressed: () => _run(context, ref, e, 'release'), child: const Text('Release')),
          OutlinedButton(onPressed: () => _run(context, ref, e, 'maintenance'), child: const Text('To maintenance')),
        ];
      case 'maintenance':
        return [
          FilledButton(onPressed: () => _run(context, ref, e, 'return'), child: const Text('Return to service')),
          OutlinedButton(onPressed: () => _run(context, ref, e, 'retire'), child: const Text('Retire')),
        ];
      default:
        return [const Chip(label: Text('Retired — no further actions'))];
    }
  }

  Future<void> _run(BuildContext context, WidgetRef ref, Equipment e, String action) async {
    try {
      await ref.read(equipmentRepositoryProvider).transition(e, action);
      ref.invalidate(equipmentDetailProvider(id));
      ref.invalidate(equipmentListProvider);
    } catch (err) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $err')));
      }
    }
  }

  Future<void> _assign(BuildContext context, WidgetRef ref, Equipment e) async {
    final projects = await ref.read(projectsProvider.future);
    if (!context.mounted) return;
    if (projects.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('No projects available.')));
      return;
    }
    var selected = projects.first.id;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Assign to project'),
          content: DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: selected,
            decoration: const InputDecoration(labelText: 'Project'),
            items: projects.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
            onChanged: (v) => setState(() => selected = v ?? selected),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Assign')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(equipmentRepositoryProvider).assign(e, selected);
      ref.invalidate(equipmentDetailProvider(id));
      ref.invalidate(equipmentListProvider);
    } catch (err) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $err')));
      }
    }
  }

  Future<void> _addLogDialog(BuildContext context, WidgetRef ref, String equipmentId) async {
    var logType = 'usage';
    final hours = TextEditingController();
    final cost = TextEditingController();
    final note = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Add log'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: logType,
                  decoration: const InputDecoration(labelText: 'Type'),
                  items: _logTypes.map((t) => DropdownMenuItem(value: t, child: Text(t.replaceAll('_', ' ')))).toList(),
                  onChanged: (v) => setState(() => logType = v ?? logType),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: hours,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Hours (optional)'),
                ),
                TextField(
                  controller: cost,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Cost (optional)'),
                ),
                TextField(controller: note, decoration: const InputDecoration(labelText: 'Note (optional)')),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(equipmentRepositoryProvider).addLog(
            equipmentId,
            logType: logType,
            hours: double.tryParse(hours.text.trim()),
            cost: double.tryParse(cost.text.trim()),
            note: note.text.trim(),
          );
      ref.invalidate(equipmentDetailProvider(id));
    } catch (err) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $err')));
      }
    }
  }
}
