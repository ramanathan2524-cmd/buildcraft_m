import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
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
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }

    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('Submittal')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(submittalDetailProvider(id))),
        data: (d) {
          final s = d.submittal;
          final isOpen = s.status == 'open';
          final hasInFlight = d.revisions.any((r) => r.status != 'reviewed');
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(submittalDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(title: '${s.number} · ${s.title}', subtitle: s.submittalType.replaceAll('_', ' '), status: s.status),
                const SizedBox(height: 20),
                SectionHeader('Revisions', trailing: isOpen && !hasInFlight
                    ? TextButton.icon(
                        onPressed: () async {
                          final notes = await _prompt(context, 'Transmittal notes (optional)');
                          await run(() => ref.read(submittalsRepositoryProvider).addRevision(id, notes: notes?.trim().isEmpty == true ? null : notes?.trim()));
                        },
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Add revision'),
                      )
                    : null),
                if (d.revisions.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No revisions yet.', style: TextStyle(color: BrandColors.textMuted))),
                ...d.revisions.map((r) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('Rev ${r.revision}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                                  const SizedBox(height: 6),
                                  Wrap(spacing: 6, children: [
                                    StatusPill(r.status),
                                    if (r.disposition != null) StatusPill(r.disposition!, icon: Icons.gavel),
                                  ]),
                                ],
                              ),
                            ),
                            if (_revActions(context, ref, r, run) case final w?) Padding(padding: const EdgeInsets.only(left: 8), child: w),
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
