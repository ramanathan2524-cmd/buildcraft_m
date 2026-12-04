import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
      }
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Daily report')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (r) {
          final isDraft = r.status == 'draft';
          final repo = ref.read(dailyReportsRepositoryProvider);
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(dailyReportDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(r.reportDate, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    Chip(label: Text(r.status)),
                  ],
                ),
                const Divider(height: 24),
                const Text('Consolidated metrics', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                ..._metricLabels.entries.map((e) => ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(e.value),
                      trailing: Text('${r.metrics[e.key] ?? 0}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    )),
                const Divider(height: 24),
                if (isDraft)
                  _EditForm(report: r, onSave: (summary, weather) => run(() => repo.update(r, summary: summary, weather: weather)))
                else ...[
                  if (r.weather != null && r.weather!.isNotEmpty) Text('Weather: ${r.weather}'),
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
