import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'proposals_repository.dart';

/// Sales proposals / quotations list. Tap to view line items and record a
/// client decision.
class ProposalsScreen extends ConsumerWidget {
  const ProposalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final proposals = ref.watch(proposalsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Proposals')),
      body: proposals.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(proposalsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.description_outlined,
              title: 'No proposals',
              message: 'Quotations and proposals will appear here.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(proposalsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final p = list[i];
                return AppCard(
                  onTap: () => context.push('/proposals/${p.id}'),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(p.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            if (p.clientName != null && p.clientName!.isNotEmpty) ...[
                              const SizedBox(height: 2),
                              Text(p.clientName!, style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                            ],
                            const SizedBox(height: 8),
                            Wrap(spacing: 6, children: [
                              if (p.number != null) StatusPill('#${p.number}', icon: Icons.tag),
                              StatusPill(p.status),
                              if (p.total != null)
                                StatusPill('${p.currency ?? ''} ${p.total}', color: BrandColors.secondary, icon: Icons.payments),
                            ]),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right),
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
}
