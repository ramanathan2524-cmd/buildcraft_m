import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'transmittals_repository.dart';

/// A single transmittal: its header, the documents on it, and the lifecycle
/// actions. Items are added/removed only while draft; issuing freezes it;
/// acknowledgement records receipt.
class TransmittalDetailScreen extends ConsumerWidget {
  const TransmittalDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(transmittalDetailProvider(id));

    Future<void> run(Future<void> Function() action) async {
      try {
        await action();
        ref.invalidate(transmittalDetailProvider(id));
        ref.invalidate(transmittalsProvider);
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
        }
      }
    }

    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('Transmittal')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(transmittalDetailProvider(id))),
        data: (d) {
          final t = d.transmittal;
          final isDraft = t.status == 'draft';
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(transmittalDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: '${t.number} · ${t.subject}',
                  subtitle: 'To ${t.toParty} · ${t.purpose.replaceAll('_', ' ')} · ${t.method}',
                  status: t.status,
                ),
                const SizedBox(height: 20),
                SectionHeader('Documents', trailing: isDraft
                    ? TextButton.icon(
                        onPressed: () => _addItemDialog(context, ref, id, run),
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Add'),
                      )
                    : null),
                if (d.items.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No documents on this transmittal.', style: TextStyle(color: BrandColors.textMuted))),
                ...d.items.map((it) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: AppCard(
                        padding: const EdgeInsets.all(12),
                        child: Row(
                          children: [
                            Container(
                              width: 36, height: 36,
                              decoration: BoxDecoration(color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(10)),
                              child: const Icon(Icons.description_outlined, size: 18, color: BrandColors.secondary),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(it.description ?? it.itemType, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                  Text('${it.itemType} · ${it.copies} cop${it.copies == 1 ? 'y' : 'ies'}', style: const TextStyle(color: BrandColors.textMuted, fontSize: 12)),
                                ],
                              ),
                            ),
                            if (isDraft)
                              IconButton(
                                icon: const Icon(Icons.delete_outline, color: BrandColors.textMuted),
                                onPressed: () => run(() => ref.read(transmittalsRepositoryProvider).removeItem(it.id)),
                              ),
                          ],
                        ),
                      ),
                    )),
                const SizedBox(height: 24),
                if (isDraft)
                  FilledButton.icon(
                    onPressed: d.items.isEmpty ? null : () => run(() => ref.read(transmittalsRepositoryProvider).issue(t)),
                    icon: const Icon(Icons.send),
                    label: const Text('Issue transmittal'),
                  ),
                if (t.status == 'issued')
                  FilledButton.icon(
                    onPressed: () => run(() => ref.read(transmittalsRepositoryProvider).acknowledge(t)),
                    icon: const Icon(Icons.check_circle_outline),
                    label: const Text('Acknowledge receipt'),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _addItemDialog(BuildContext context, WidgetRef ref, String transmittalId, Future<void> Function(Future<void> Function()) run) async {
    final desc = TextEditingController();
    final copies = TextEditingController(text: '1');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
          scrollable: true,
        title: const Text('Add document'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: desc, decoration: const InputDecoration(labelText: 'Description')),
            TextField(controller: copies, decoration: const InputDecoration(labelText: 'Copies'), keyboardType: TextInputType.number),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add')),
        ],
      ),
    );
    if (ok != true || desc.text.trim().isEmpty) return;
    final n = int.tryParse(copies.text.trim()) ?? 1;
    await run(() => ref.read(transmittalsRepositoryProvider).addItem(
          transmittalId,
          itemType: 'other',
          description: desc.text.trim(),
          copies: n < 1 ? 1 : n,
        ));
  }
}
