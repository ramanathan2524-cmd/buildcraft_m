import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'leads_repository.dart';

/// CRM lead list with stage progression. Raise a lead and move it through the
/// pipeline (new → qualified → proposal → won / lost).
class LeadsScreen extends ConsumerWidget {
  const LeadsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final leads = ref.watch(leadsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Leads')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _createDialog(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('New lead'),
      ),
      body: leads.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(leadsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.handshake_outlined,
              title: 'No leads',
              message: 'Add a lead to start tracking your sales pipeline.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(leadsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final l = list[i];
                return AppCard(
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            if (l.company != null && l.company!.isNotEmpty) ...[
                              const SizedBox(height: 2),
                              Text(l.company!, style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                            ],
                            const SizedBox(height: 8),
                            Wrap(spacing: 6, children: [
                              StatusPill(l.stage),
                              if (l.estimatedValue != null)
                                StatusPill('${l.currency ?? ''} ${l.estimatedValue}',
                                    color: BrandColors.secondary, icon: Icons.payments),
                            ]),
                          ],
                        ),
                      ),
                      PopupMenuButton<String>(
                        icon: const Icon(Icons.more_vert),
                        onSelected: (s) => _setStage(context, ref, l, s),
                        itemBuilder: (_) => leadStages
                            .where((s) => s != l.stage)
                            .map((s) => PopupMenuItem(value: s, child: Text('→ $s')))
                            .toList(),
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

  Future<void> _setStage(BuildContext context, WidgetRef ref, Lead l, String stage) async {
    try {
      await ref.read(leadsRepositoryProvider).setStage(l, stage);
      ref.invalidate(leadsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _createDialog(BuildContext context, WidgetRef ref) async {
    final title = TextEditingController();
    final company = TextEditingController();
    final value = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New lead'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: company, decoration: const InputDecoration(labelText: 'Company (optional)')),
            TextField(
              controller: value,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Estimated value (optional)'),
            ),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add')),
        ],
      ),
    );
    if (ok != true || title.text.trim().length < 2) return;
    try {
      await ref.read(leadsRepositoryProvider).create(
            title: title.text.trim(),
            company: company.text.trim(),
            estimatedValue: num.tryParse(value.text.trim()),
          );
      ref.invalidate(leadsProvider);
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Lead added')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
