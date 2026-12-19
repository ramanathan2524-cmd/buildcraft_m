import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'daily_reports_repository.dart';

class DailyReportsScreen extends ConsumerWidget {
  const DailyReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reports = ref.watch(dailyReportsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Daily reports')),
      floatingActionButton: projectId == null || !canUse(ref, 'report:create')
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _generate(context, ref, projectId),
              icon: const Icon(Icons.today),
              label: const Text("Generate today's"),
            ),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: reports.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(dailyReportsProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(icon: Icons.article_outlined, title: 'No reports yet', message: "Generate today's report to get started.");
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(dailyReportsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16,10,16,104),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final r = list[i];
                      return AppCard(
                        onTap: () => context.push('/daily-reports/${r.id}'),
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Container(
                              width: 44, height: 44,
                              decoration: BoxDecoration(color: BrandColors.info.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
                              child: const Icon(Icons.article_outlined, color: BrandColors.info),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(r.reportDate, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 2),
                                  Text('Attendance ${r.metrics['attendance_count'] ?? 0} · Tasks ${r.metrics['tasks_completed'] ?? 0}',
                                      style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            StatusPill(r.status),
                          ],
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _generate(BuildContext context, WidgetRef ref, String projectId) async {
    final date = DateTime.now().toIso8601String().substring(0, 10);
    try {
      final r = await ref.read(dailyReportsRepositoryProvider).generate(projectId, date);
      ref.invalidate(dailyReportsProvider);
      if (context.mounted) context.push('/daily-reports/${r.id}');
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
