import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/ui.dart';
import '../projects/projects_provider.dart';
import '../procurement/vendors_repository.dart';
import 'rfqs_repository.dart';

/// Project-scoped RFQ register. Pick a project, see its RFQs, raise a new draft
/// (with line items and invited vendors), and tap through to quote, compare and
/// award.
class RfqsScreen extends ConsumerWidget {
  const RfqsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final projects = ref.watch(projectsProvider);
    final selected = ref.watch(selectedRfqProjectProvider);
    final rfqs = ref.watch(rfqsProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('RFQs')),
      floatingActionButton: selected == null
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _createDialog(context, ref, selected),
              icon: const Icon(Icons.add),
              label: const Text('New RFQ'),
            ),
      body: projects.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (projectList) {
          if (projectList.isEmpty) return const Center(child: Text('No projects available.'));
          if (selected == null) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              ref.read(selectedRfqProjectProvider.notifier).state = projectList.first.id;
            });
          }
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(12),
                child: DropdownButtonFormField<String>(
                  initialValue: selected ?? projectList.first.id,
                  decoration: const InputDecoration(labelText: 'Project', border: OutlineInputBorder()),
                  items: projectList.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                  onChanged: (v) => ref.read(selectedRfqProjectProvider.notifier).state = v,
                ),
              ),
              Expanded(
                child: rfqs.when(
                  loading: () => const LoadingState(),
                  error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(rfqsProvider)),
                  data: (list) {
                    if (list.isEmpty) {
                      return const EmptyState(icon: Icons.request_quote, title: 'No RFQs', message: 'Raise a request for quotation to invite vendors.');
                    }
                    return RefreshIndicator(
                      onRefresh: () async => ref.invalidate(rfqsProvider),
                      child: ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: list.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (context, i) {
                          final r = list[i];
                          return AppCard(
                            onTap: () => context.push('/rfqs/${r.id}'),
                            child: Row(
                              children: [
                                Expanded(child: Text('${r.number} · ${r.title}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700))),
                                const SizedBox(width: 10),
                                StatusPill(r.status),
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
          );
        },
      ),
    );
  }

  Future<void> _createDialog(BuildContext context, WidgetRef ref, String projectId) async {
    final title = TextEditingController();
    final rows = <({TextEditingController desc, TextEditingController qty, TextEditingController unit})>[
      (desc: TextEditingController(), qty: TextEditingController(), unit: TextEditingController()),
    ];
    final selectedVendors = <String>{};
    final vendors = await ref.read(vendorsProvider.future);
    if (!context.mounted) return;

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('New RFQ'),
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
                  const SizedBox(height: 12),
                  const Text('Items', style: TextStyle(fontWeight: FontWeight.w600)),
                  for (var i = 0; i < rows.length; i++)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(flex: 3, child: TextField(controller: rows[i].desc, decoration: const InputDecoration(labelText: 'Description'))),
                          const SizedBox(width: 6),
                          Expanded(child: TextField(controller: rows[i].qty, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Qty'))),
                          const SizedBox(width: 6),
                          Expanded(child: TextField(controller: rows[i].unit, decoration: const InputDecoration(labelText: 'Unit'))),
                        ],
                      ),
                    ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: () => setState(() => rows.add((desc: TextEditingController(), qty: TextEditingController(), unit: TextEditingController()))),
                      icon: const Icon(Icons.add),
                      label: const Text('Add item'),
                    ),
                  ),
                  const Divider(),
                  const Text('Invite vendors', style: TextStyle(fontWeight: FontWeight.w600)),
                  if (vendors.isEmpty) const Text('No vendors yet — you can add them after creating.'),
                  for (final v in vendors)
                    CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(v.name),
                      value: selectedVendors.contains(v.id),
                      onChanged: (on) => setState(() => on == true ? selectedVendors.add(v.id) : selectedVendors.remove(v.id)),
                    ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (created != true || title.text.trim().isEmpty) return;
    final items = <({String description, double quantity, String? unit})>[];
    for (final r in rows) {
      final desc = r.desc.text.trim();
      final qty = double.tryParse(r.qty.text.trim());
      if (desc.isEmpty || qty == null || qty <= 0) continue;
      final unit = r.unit.text.trim();
      items.add((description: desc, quantity: qty, unit: unit.isEmpty ? null : unit));
    }
    if (items.isEmpty) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Add at least one item.')));
      return;
    }
    try {
      await ref.read(rfqsRepositoryProvider).create(
            projectId: projectId,
            title: title.text.trim(),
            items: items,
            vendorIds: selectedVendors.toList(),
          );
      ref.invalidate(rfqsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
    }
  }
}
