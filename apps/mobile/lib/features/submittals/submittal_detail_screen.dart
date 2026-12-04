import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'submittals_repository.dart';

const _dispoLabels = {
  'approved': 'Approve',
  'approved_as_noted': 'Approve as noted',
  'revise_and_resubmit': 'Revise & resubmit',
  'rejected': 'Reject',
};

class SubmittalDetailScreen extends ConsumerWidget {
  const SubmittalDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(submittalDetailProvider(id));

    Future<void> run(Future<void> Function() action) async {
      try {
        await action();
        ref.invalidate(submittalDetailProvider(id));
        ref.invalidate(submittalsProvider);
      } catch (e) {
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
      }
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Submittal')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (d) {
          final s = d.submittal;
          final isOpen = s.status == 'open';
          final hasInFlight = d.revisions.any((r) => r.status != 'reviewed');
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(submittalDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text('${s.number} · ${s.title}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(s.submittalType.replaceAll('_', ' ')),
                const SizedBox(height: 8),
                Chip(label: Text(s.status)),
                const Divider(height: 24),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Revisions', style: TextStyle(fontWeight: FontWeight.w700)),
                    if (isOpen && !hasInFlight)
                      TextButton.icon(
                        onPressed: () async {
                          final notes = await _prompt(context, 'Transmittal notes (optional)');
                          await run(() => ref.read(submittalsRepositoryProvider).addRevision(id, notes: notes?.trim().isEmpty == true ? null : notes?.trim()));
                        },
                        icon: const Icon(Icons.add),
                        label: const Text('Add revision'),
                      ),
                  ],
                ),
                if (d.revisions.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No revisions yet.')),
                ...d.revisions.map((r) => Card(
                      child: ListTile(
                        title: Text('Rev ${r.revision}'),
                        subtitle: Text('${r.status}${r.disposition != null ? ' · ${r.disposition!.replaceAll('_', ' ')}' : ''}'),
                        trailing: _revActions(context, ref, r, run),
                      ),
                    )),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget? _revActions(BuildContext context, WidgetRef ref, SubmittalRevision r, Future<void> Function(Future<void> Function()) run) {
    if (r.status == 'draft') {
      return FilledButton(
        onPressed: () => run(() => ref.read(submittalsRepositoryProvider).submitRevision(r)),
        child: const Text('Submit'),
      );
    }
    if (r.status == 'submitted') {
      return PopupMenuButton<String>(
        child: const Padding(padding: EdgeInsets.all(8), child: Text('Review ▾')),
        itemBuilder: (_) => _dispoLabels.entries.map((e) => PopupMenuItem(value: e.key, child: Text(e.value))).toList(),
        onSelected: (disp) => run(() => ref.read(submittalsRepositoryProvider).reviewRevision(r, disp)),
      );
    }
    return null;
  }
}

Future<String?> _prompt(BuildContext context, String label) {
  final ctrl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(label),
      content: TextField(controller: ctrl, autofocus: true, decoration: InputDecoration(labelText: label)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Skip')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
