import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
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
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Inspection')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(inspectionDetailProvider(id))),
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
                DetailHeaderCard(
                  title: insp.title.isEmpty ? '(untitled)' : insp.title,
                  status: insp.status,
                  subtitle: isDraft && pending > 0 ? '$pending item(s) still to answer' : null,
                ),
                const SizedBox(height: 20),
                const SectionHeader('Checklist'),
                ...d.items.map((it) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(it.text, style: const TextStyle(fontWeight: FontWeight.w600)),
                            const SizedBox(height: 10),
                            if (isDraft && canUse(ref, 'inspection:update'))
                              Wrap(
                                spacing: 8,
                                children: _responses.map((r) => ChoiceChip(
                                      label: Text(r.toUpperCase()),
                                      selected: it.response == r,
                                      selectedColor: statusColor(r),
                                      labelStyle: TextStyle(color: it.response == r ? Colors.white : BrandColors.textPrimary, fontWeight: FontWeight.w700, fontSize: 12),
                                      showCheckmark: false,
                                      onSelected: (_) => run(() => repo.respond(id, it.id, r, comment: it.comment)),
                                    )).toList(),
                              )
                            else
                              StatusPill(it.response),
                            if (it.comment != null && it.comment!.isNotEmpty)
                              Padding(padding: const EdgeInsets.only(top: 8), child: Text(it.comment!, style: const TextStyle(color: BrandColors.textMuted, fontSize: 13))),
                          ],
                        ),
                      ),
                    )),
                const SizedBox(height: 16),
                if (isDraft && canUse(ref, 'inspection:update'))
                  FilledButton.icon(
                    onPressed: pending > 0 ? null : () => run(() => repo.submit(insp)),
                    icon: const Icon(Icons.send),
                    label: Text(pending > 0 ? '$pending item(s) unanswered' : 'Submit for approval'),
                  ),
                if (insp.status == 'submitted' && canUse(ref, 'inspection:approve')) ...[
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
                if (insp.status == 'failed' && canUse(ref, 'inspection:create'))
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
