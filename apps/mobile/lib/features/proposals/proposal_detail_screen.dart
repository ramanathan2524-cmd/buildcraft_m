import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'proposals_repository.dart';

/// Proposal detail: line items and a client decision (accept / reject) for a
/// sent proposal. Needs proposal:manage; a 403 surfaces as a snackbar.
class ProposalDetailScreen extends ConsumerWidget {
  const ProposalDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(proposalDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Proposal')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(proposalDetailProvider(id))),
        data: (d) {
          final p = d.proposal;
          final sent = p.status == 'sent';
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(proposalDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: p.title,
                  subtitle: p.clientName,
                  status: d.isExpired ? 'expired' : p.status,
                  chips: [
                    if (p.number != null) StatusPill('#${p.number}', icon: Icons.tag),
                    if (p.total != null)
                      StatusPill('${p.currency ?? ''} ${p.total}', color: BrandColors.secondary, icon: Icons.payments),
                    if (p.validUntil != null) StatusPill('valid to ${p.validUntil!.split('T').first}', icon: Icons.event),
                  ],
                ),
                if (sent) ...[
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _decide(context, ref, p, 'reject'),
                          icon: const Icon(Icons.close, color: BrandColors.danger),
                          label: const Text('Reject', style: TextStyle(color: BrandColors.danger)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: () => _decide(context, ref, p, 'accept'),
                          icon: const Icon(Icons.check),
                          label: const Text('Accept'),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 20),
                const SectionHeader('Line items'),
                if (d.items.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('No line items.'))
                else
                  ...d.items.map((it) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: AppCard(
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(it.description, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                    const SizedBox(height: 4),
                                    Text('${it.quantity} ${it.unit ?? ''} × ${it.rate}',
                                        style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                  ],
                                ),
                              ),
                              Text('${p.currency ?? ''} ${it.amount}',
                                  style: const TextStyle(fontWeight: FontWeight.w700)),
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

  Future<void> _decide(BuildContext context, WidgetRef ref, Proposal p, String decision) async {
    String? note;
    if (decision == 'reject') {
      note = await _prompt(context, 'Reason (optional)');
    }
    try {
      await ref.read(proposalsRepositoryProvider).decide(p, decision, note: note);
      ref.invalidate(proposalDetailProvider(id));
      ref.invalidate(proposalsProvider);
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(decision == 'accept' ? 'Accepted' : 'Rejected')));
      }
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
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Skip')),
        FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('OK')),
      ],
    ),
  );
}
