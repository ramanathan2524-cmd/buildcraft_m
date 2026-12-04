import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
      appBar: AppBar(title: const Text('Equipment')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (d) {
          final e = d.equipment;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(equipmentDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text('${e.code} · ${e.name}', style: Theme.of(context).textTheme.titleLarge),
                const SizedBox(height: 4),
                Text('${_label(e.category)} · ${e.ownership} · status: ${e.status}'),
                if (double.tryParse(e.dailyRate) != null && double.parse(e.dailyRate) > 0)
                  Padding(padding: const EdgeInsets.only(top: 4), child: Text('Daily rate: ${e.dailyRate}')),
                if (e.notes != null && e.notes!.isNotEmpty)
                  Padding(padding: const EdgeInsets.only(top: 4), child: Text(e.notes!)),
                const SizedBox(height: 16),
                Wrap(spacing: 8, runSpacing: 8, children: _actionsFor(context, ref, e)),
                const Divider(height: 32),
                Row(
                  children: [
                    Text('Logs', style: Theme.of(context).textTheme.titleMedium),
                    const Spacer(),
                    TextButton.icon(
                      onPressed: () => _addLogDialog(context, ref, e.id),
                      icon: const Icon(Icons.add),
                      label: const Text('Add log'),
                    ),
                  ],
                ),
                if (d.logs.isEmpty) const Padding(padding: EdgeInsets.all(8), child: Text('No logs yet.')),
                for (final l in d.logs)
                  ListTile(
                    dense: true,
                    leading: const Icon(Icons.history),
                    title: Text('${_label(l.logType)} · ${l.logDate}'),
                    subtitle: Text([
                      if (double.tryParse(l.hours) != null && double.parse(l.hours) > 0) '${l.hours} h',
                      if (double.tryParse(l.cost) != null && double.parse(l.cost) > 0) 'cost ${l.cost}',
                      if (l.note != null && l.note!.isNotEmpty) l.note!,
                    ].join(' · ')),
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
