import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'equipment_repository.dart';

const _statuses = ['available', 'assigned', 'maintenance', 'retired'];
const _categories = ['excavator', 'crane', 'loader', 'vehicle', 'generator', 'pump', 'power_tool', 'other'];

/// Org-level plant & machinery register. Filter by status, register new
/// equipment, and tap through to drive its state machine and logs.
class EquipmentScreen extends ConsumerWidget {
  const EquipmentScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final filter = ref.watch(equipmentStatusFilterProvider);
    final equipment = ref.watch(equipmentListProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Equipment')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _registerDialog(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('Register'),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(
              children: [
                ChoiceChip(
                  label: const Text('All'),
                  selected: filter.isEmpty,
                  onSelected: (_) => ref.read(equipmentStatusFilterProvider.notifier).state = '',
                ),
                const SizedBox(width: 8),
                for (final s in _statuses) ...[
                  ChoiceChip(
                    label: Text(_label(s)),
                    selected: filter == s,
                    onSelected: (_) => ref.read(equipmentStatusFilterProvider.notifier).state = s,
                  ),
                  const SizedBox(width: 8),
                ],
              ],
            ),
          ),
          Expanded(
            child: equipment.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text('No equipment.'));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(equipmentListProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final e = list[i];
                      return ListTile(
                        leading: Icon(_icon(e.category)),
                        title: Text('${e.code} · ${e.name}'),
                        subtitle: Text('${_label(e.category)} · ${e.ownership}'),
                        trailing: _StatusChip(e.status),
                        onTap: () => context.push('/equipment/${e.id}'),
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

  static String _label(String v) => v.replaceAll('_', ' ');

  static IconData _icon(String category) => switch (category) {
        'excavator' => Icons.agriculture,
        'crane' => Icons.construction,
        'loader' => Icons.front_loader,
        'vehicle' => Icons.local_shipping,
        'generator' => Icons.bolt,
        'pump' => Icons.water_drop,
        'power_tool' => Icons.handyman,
        _ => Icons.precision_manufacturing,
      };

  Future<void> _registerDialog(BuildContext context, WidgetRef ref) async {
    final name = TextEditingController();
    final rate = TextEditingController();
    var category = 'other';
    var ownership = 'owned';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Register equipment'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: name, decoration: const InputDecoration(labelText: 'Name')),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: category,
                  decoration: const InputDecoration(labelText: 'Category'),
                  items: _categories.map((c) => DropdownMenuItem(value: c, child: Text(_label(c)))).toList(),
                  onChanged: (v) => setState(() => category = v ?? category),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: ownership,
                  decoration: const InputDecoration(labelText: 'Ownership'),
                  items: const [
                    DropdownMenuItem(value: 'owned', child: Text('Owned')),
                    DropdownMenuItem(value: 'hired', child: Text('Hired')),
                  ],
                  onChanged: (v) => setState(() => ownership = v ?? ownership),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: rate,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Daily rate (optional)'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Register')),
          ],
        ),
      ),
    );
    if (ok != true || name.text.trim().length < 2) return;
    try {
      await ref.read(equipmentRepositoryProvider).create(
            name: name.text.trim(),
            category: category,
            ownership: ownership,
            dailyRate: double.tryParse(rate.text.trim()),
          );
      ref.invalidate(equipmentListProvider);
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
      }
    }
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip(this.status);
  final String status;

  @override
  Widget build(BuildContext context) {
    final color = switch (status) {
      'available' => Colors.green,
      'assigned' => Colors.blue,
      'maintenance' => Colors.orange,
      'retired' => Colors.grey,
      _ => Colors.grey,
    };
    return Chip(
      label: Text(status, style: const TextStyle(fontSize: 12)),
      backgroundColor: color.withValues(alpha: 0.15),
      side: BorderSide(color: color.withValues(alpha: 0.4)),
      visualDensity: VisualDensity.compact,
    );
  }
}
