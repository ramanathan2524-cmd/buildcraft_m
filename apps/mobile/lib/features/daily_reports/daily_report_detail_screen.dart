import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import 'daily_reports_repository.dart';

const _metricLabels = {
  'attendance_count': 'Attendance',
  'tasks_completed': 'Tasks completed',
  'issues_raised': 'Issues raised',
  'safety_incidents': 'Safety incidents',
  'inspections': 'Inspections',
  'media_uploaded': 'Media uploaded',
};

class DailyReportDetailScreen extends ConsumerWidget {
  const DailyReportDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(dailyReportDetailProvider(id));

    Future<void> run(Future<void> Function() action) async {
      try {
        await action();
        ref.invalidate(dailyReportDetailProvider(id));
        ref.invalidate(dailyReportsProvider);
      } catch (e) {
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Daily report')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(dailyReportDetailProvider(id))),
        data: (r) {
          final isDraft = r.status == 'draft';
          final repo = ref.read(dailyReportsRepositoryProvider);
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(dailyReportDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(title: r.reportDate, status: r.status),
                const SizedBox(height: 20),
                const SectionHeader('Consolidated metrics'),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                    child: Column(
                      children: [
                        for (final e in _metricLabels.entries)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            child: Row(
                              children: [
                                Expanded(child: Text(e.value, style: const TextStyle(fontSize: 14))),
                                Text('${r.metrics[e.key] ?? 0}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                if (isDraft)
                  _EditForm(report: r, onSave: (summary, weather) => run(() => repo.update(r, summary: summary, weather: weather)))
                else ...[
                  if (r.weather != null && r.weather!.isNotEmpty) MetaRow('Weather', r.weather!),
                  if (r.summary != null && r.summary!.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(r.summary!)),
                ],
                const SizedBox(height: 16),
                if (isDraft)
                  FilledButton.icon(
                    onPressed: () => run(() => repo.submit(r)),
                    icon: const Icon(Icons.send),
                    label: const Text('Submit report'),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _EditForm extends StatefulWidget {
  const _EditForm({required this.report, required this.onSave});
  final DailyReport report;
  final Future<void> Function(String summary, String weather) onSave;

  @override
  State<_EditForm> createState() => _EditFormState();
}

class _EditFormState extends State<_EditForm> {
  late final TextEditingController _summary = TextEditingController(text: widget.report.summary ?? '');
  late final TextEditingController _weather = TextEditingController(text: widget.report.weather ?? '');

  @override
  void dispose() {
    _summary.dispose();
    _weather.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(controller: _weather, decoration: const InputDecoration(labelText: 'Weather')),
        const SizedBox(height: 8),
        TextField(controller: _summary, decoration: const InputDecoration(labelText: 'Summary'), maxLines: 4),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => widget.onSave(_summary.text, _weather.text),
          icon: const Icon(Icons.save),
          label: const Text('Save draft'),
        ),
      ],
    );
  }
}
