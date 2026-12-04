import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../common/project_picker.dart';
import 'daily_reports_repository.dart';

class DailyReportsScreen extends ConsumerWidget {
  const DailyReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reports = ref.watch(dailyReportsProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Daily reports')),
      floatingActionButton: projectId == null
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
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Failed: $e')),
              data: (list) {
                if (list.isEmpty) return const Center(child: Text("No reports yet — generate today's."));
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(dailyReportsProvider),
                  child: ListView.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final r = list[i];
                      return ListTile(
                        leading: const Icon(Icons.article_outlined),
                        title: Text(r.reportDate),
                        subtitle: Text('Attendance ${r.metrics['attendance_count'] ?? 0} · Tasks ${r.metrics['tasks_completed'] ?? 0}'),
                        trailing: Chip(label: Text(r.status)),
                        onTap: () => context.push('/daily-reports/${r.id}'),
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
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
    }
  }
}
