import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
        }
      }
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Transmittal')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (d) {
          final t = d.transmittal;
          final isDraft = t.status == 'draft';
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(transmittalDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text('${t.number} · ${t.subject}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text('To ${t.toParty} · ${t.purpose.replaceAll('_', ' ')} · ${t.method}'),
                const SizedBox(height: 8),
                Chip(label: Text(t.status)),
                const Divider(height: 24),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Documents', style: TextStyle(fontWeight: FontWeight.w700)),
                    if (isDraft)
                      TextButton.icon(
                        onPressed: () => _addItemDialog(context, ref, id, run),
                        icon: const Icon(Icons.add),
                        label: const Text('Add'),
                      ),
                  ],
                ),
                if (d.items.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No documents on this transmittal.')),
                ...d.items.map((it) => ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.description_outlined),
                      title: Text(it.description ?? it.itemType),
                      subtitle: Text('${it.itemType} · ${it.copies} cop${it.copies == 1 ? 'y' : 'ies'}'),
                      trailing: isDraft
                          ? IconButton(
                              icon: const Icon(Icons.delete_outline),
                              onPressed: () => run(() => ref.read(transmittalsRepositoryProvider).removeItem(it.id)),
                            )
                          : null,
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
