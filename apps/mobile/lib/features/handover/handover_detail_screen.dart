import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'handover_repository.dart';

/// Handover package detail: contents + accept / reject when issued (needs
/// handover:accept; a 403 surfaces as a snackbar).
class HandoverDetailScreen extends ConsumerWidget {
  const HandoverDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(handoverDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Handover package')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(handoverDetailProvider(id))),
        data: (d) {
          final p = d.package;
          final issued = p.status == 'issued';
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(handoverDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: p.title,
                  subtitle: p.description,
                  status: p.status,
                  chips: [if (p.code != null) StatusPill(p.code!, icon: Icons.tag)],
                ),
                if (issued && canUse(ref, 'handover:accept')) ...[
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _reject(context, ref, p),
                          icon: const Icon(Icons.close, color: BrandColors.danger),
                          label: const Text('Reject', style: TextStyle(color: BrandColors.danger)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: () => _accept(context, ref, p),
                          icon: const Icon(Icons.check),
                          label: const Text('Accept'),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 20),
                const SectionHeader('Contents'),
                if (d.items.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Text('No items in this package.'))
                else
                  ...d.items.map((it) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: AppCard(
                          child: Row(
                            children: [
                              const Icon(Icons.description_outlined, color: BrandColors.textMuted),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(it.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                    const SizedBox(height: 4),
                                    StatusPill(it.itemType),
                                    if (it.notes != null && it.notes!.isNotEmpty) ...[
                                      const SizedBox(height: 6),
                                      Text(it.notes!, style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      )),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _accept(BuildContext context, WidgetRef ref, HandoverPackage p) async {
    try {
      await ref.read(handoverRepositoryProvider).accept(p);
      ref.invalidate(handoverDetailProvider(id));
      ref.invalidate(handoverProvider);
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Package accepted')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _reject(BuildContext context, WidgetRef ref, HandoverPackage p) async {
    final reason = await _prompt(context, 'Reason for rejection');
    if (reason == null || reason.trim().length < 2) return;
    try {
      await ref.read(handoverRepositoryProvider).reject(p, reason.trim());
      ref.invalidate(handoverDetailProvider(id));
      ref.invalidate(handoverProvider);
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Package rejected')));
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
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Submit')),
      ],
    ),
  );
}
