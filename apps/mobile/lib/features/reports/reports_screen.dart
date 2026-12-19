import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/ui.dart';
import 'reports_repository.dart';

/// Saved report snapshots. Tap to view the captured figures.
class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reports = ref.watch(reportsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Reports')),
      body: reports.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(reportsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.insights,
              title: 'No report snapshots',
              message: 'Scheduled report snapshots will appear here.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(reportsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final r = list[i];
                return AppCard(
                  onTap: () => context.push('/reports/${r.id}'),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(r.source.replaceAll('_', ' '),
                                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 6),
                            StatusPill(r.generatedAt.isNotEmpty ? r.generatedAt.split('T').first : 'snapshot', icon: Icons.event),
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
