import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'maintenance_repository.dart';

/// Planned preventive-maintenance work orders. Mark one complete (notes
/// required; needs maintenance:perform — a 403 surfaces as a snackbar).
class MaintenanceScreen extends ConsumerWidget {
  const MaintenanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final wos = ref.watch(workOrdersProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Maintenance')),
      body: wos.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(workOrdersProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.build_circle,
              title: 'No work orders',
              message: 'Planned maintenance work orders will appear here.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(workOrdersProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final wo = list[i];
                final open = wo.status == 'open' || wo.status == 'in_progress' || wo.status == 'overdue';
                return AppCard(
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(wo.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 6),
                            Wrap(spacing: 6, children: [
                              if (wo.code != null) StatusPill(wo.code!, icon: Icons.tag),
                              StatusPill(wo.status),
                              if (wo.dueDate != null)
                                StatusPill(wo.dueDate!.split('T').first, color: BrandColors.warning, icon: Icons.event),
                            ]),
                          ],
                        ),
                      ),
                      if (open)
                        IconButton.filled(
                          tooltip: 'Complete',
                          onPressed: () => _complete(context, ref, wo),
                          icon: const Icon(Icons.check),
                        ),
                    ],
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }

  Future<void> _complete(BuildContext context, WidgetRef ref, WorkOrder wo) async {
    final notes = await _prompt(context, 'Completion notes');
    if (notes == null || notes.trim().length < 2) return;
    try {
      await ref.read(maintenanceRepositoryProvider).complete(wo, notes.trim());
      ref.invalidate(workOrdersProvider);
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Work order completed')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}

Future<String?> _prompt(BuildContext context, String label) {
  final ctrl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(label),
      content: TextField(controller: ctrl, autofocus: true, maxLines: 3, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Save')),
      ],
    ),
  );
}
