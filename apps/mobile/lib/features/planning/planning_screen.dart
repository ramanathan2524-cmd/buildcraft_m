import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'planning_repository.dart';

/// Read-only project schedule (CPM): a summary plus the activity list with
/// critical-path and float flags.
class PlanningScreen extends ConsumerWidget {
  const PlanningScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final schedule = ref.watch(scheduleProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Design studio', title: Text('Planning')),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: schedule.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(scheduleProvider)),
              data: (s) {
                if (s == null) {
                  return const EmptyState(icon: Icons.timeline, title: 'Select a project', message: 'Pick a project to view its schedule.');
                }
                if (s.activities.isEmpty) {
                  return const EmptyState(
                    icon: Icons.timeline,
                    title: 'No schedule',
                    message: 'No activities have been planned for this project.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(scheduleProvider),
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              Expanded(
                                child: _metric('Duration', '${s.projectDurationDays}d'),
                              ),
                              Expanded(child: _metric('Complete', '${s.percentComplete}%')),
                            ]),
                            const SizedBox(height: 10),
                            Wrap(spacing: 6, runSpacing: 6, children: [
                              if (s.startDate != null) StatusPill('start ${s.startDate!.split('T').first}', icon: Icons.play_arrow),
                              if (s.finishDate != null) StatusPill('finish ${s.finishDate!.split('T').first}', icon: Icons.flag),
                              if (s.hasCycle) const StatusPill('has cycle', color: BrandColors.danger, icon: Icons.error),
                            ]),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      const SectionHeader('Activities'),
                      ...s.activities.map((a) => Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: AppCard(
                              child: Row(
                                children: [
                                  Icon(
                                    a.isMilestone ? Icons.diamond : Icons.task_alt,
                                    size: 20,
                                    color: a.critical ? BrandColors.danger : BrandColors.textMuted,
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('${a.wbsCode != null ? '${a.wbsCode}  ' : ''}${a.name}',
                                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                        const SizedBox(height: 6),
                                        Wrap(spacing: 6, children: [
                                          StatusPill('${a.durationDays}d', icon: Icons.schedule),
                                          if (a.critical)
                                            const StatusPill('critical', color: BrandColors.danger, icon: Icons.priority_high)
                                          else
                                            StatusPill('${a.totalFloat}d float', color: BrandColors.success),
                                          if (a.startDate != null)
                                            StatusPill(a.startDate!.split('T').first, color: BrandColors.info, icon: Icons.event),
                                        ]),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          )),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _metric(String label, String value) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: BrandColors.secondary)),
          Text(label, style: const TextStyle(color: BrandColors.textMuted, fontSize: 12, fontWeight: FontWeight.w600)),
        ],
      );
}
