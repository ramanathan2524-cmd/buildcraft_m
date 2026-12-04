import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'inspections_repository.dart';

const _responses = ['pass', 'fail', 'na'];

class InspectionDetailScreen extends ConsumerWidget {
  const InspectionDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(inspectionDetailProvider(id));

    Future<void> run(Future<void> Function() action) async {
      try {
        await action();
        ref.invalidate(inspectionDetailProvider(id));
        ref.invalidate(inspectionsProvider);
      } catch (e) {
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
      }
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Inspection')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (d) {
          final insp = d.inspection;
          final isDraft = insp.status == 'draft';
          final pending = d.items.where((it) => it.response == 'pending').length;
          final repo = ref.read(inspectionsRepositoryProvider);
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(inspectionDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(insp.title.isEmpty ? '(untitled)' : insp.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Chip(label: Text(insp.status)),
                const Divider(height: 24),
                ...d.items.map((it) => Card(
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(it.text),
                            const SizedBox(height: 8),
                            if (isDraft)
                              Wrap(
                                spacing: 8,
                                children: _responses.map((r) => ChoiceChip(
                                      label: Text(r.toUpperCase()),
                                      selected: it.response == r,
                                      onSelected: (_) => run(() => repo.respond(id, it.id, r, comment: it.comment)),
                                    )).toList(),
                              )
                            else
                              Chip(label: Text(it.response.toUpperCase())),
                            if (it.comment != null && it.comment!.isNotEmpty)
                              Padding(padding: const EdgeInsets.only(top: 6), child: Text(it.comment!, style: const TextStyle(color: Colors.black54))),
                          ],
                        ),
                      ),
                    )),
                const SizedBox(height: 16),
                if (isDraft)
                  FilledButton.icon(
                    onPressed: pending > 0 ? null : () => run(() => repo.submit(insp)),
                    icon: const Icon(Icons.send),
                    label: Text(pending > 0 ? '$pending item(s) unanswered' : 'Submit for approval'),
                  ),
                if (insp.status == 'submitted') ...[
                  FilledButton.icon(
                    onPressed: () => _approve(context, ref, insp, 'passed', run),
                    icon: const Icon(Icons.check_circle),
                    label: const Text('Approve — Pass'),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: () => _approve(context, ref, insp, 'failed', run),
                    icon: const Icon(Icons.cancel),
                    label: const Text('Approve — Fail'),
                  ),
                ],
                if (insp.status == 'failed')
                  FilledButton.icon(
                    onPressed: () => run(() => repo.reinspect(insp)),
                    icon: const Icon(Icons.refresh),
                    label: const Text('Create re-inspection'),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _approve(BuildContext context, WidgetRef ref, Inspection insp, String result, Future<void> Function(Future<void> Function()) run) async {
    final ctrl = TextEditingController();
    final sig = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Sign off — ${result == 'passed' ? 'Pass' : 'Fail'}'),
        content: TextField(controller: ctrl, autofocus: true, decoration: const InputDecoration(labelText: 'Your name (signature)')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Sign')),
        ],
      ),
    );
    if (sig == null || sig.trim().isEmpty) return;
    await run(() => ref.read(inspectionsRepositoryProvider).approve(insp, result, sig.trim()));
  }
}
