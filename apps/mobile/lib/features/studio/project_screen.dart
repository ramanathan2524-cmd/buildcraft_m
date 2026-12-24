import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../land/land_repository.dart' show rupees;
import '../org/active_org.dart';
import '../org/org_providers.dart';
import 'studio_common.dart';

const projectPhases = {'design': 'Design', 'approvals': 'Approvals', 'construction': 'Construction', 'finishing': 'Finishing', 'handover': 'Handover'};
const projectHealth = {'on_track': 'On track', 'at_risk': 'At risk', 'delayed': 'Delayed', 'on_hold': 'On hold'};

final projectSummaryProvider = FutureProvider.autoDispose<Json?>((ref) async {
  final id = ref.watch(selectedProjectIdProvider);
  if (ref.watch(activeOrgIdProvider) == null || id == null) return null;
  return (await ref.read(studioApiProvider).get('/projects/$id/summary')) as Json;
});

String projectEvent(Json a) => switch (a['kind']) {
      'progress' => 'Progress set to ${a['detail']}%',
      'report' => 'Site report sent for ${shortDate(a['detail'])}',
      'drawing' => 'Drawing added: ${a['detail']}',
      'permit' => 'Granted: ${a['detail']}',
      _ => 'Issue raised: ${a['detail']}',
    };

/// One project at a glance.
class ProjectScreen extends ConsumerWidget {
  const ProjectScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(projectSummaryProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Management', title: Text('Project')),
      body: SafeArea(
        child: Column(children: [
          const ProjectPicker(),
          Expanded(
            child: summary.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: why(e), onRetry: () => ref.invalidate(projectSummaryProvider)),
              data: (s) => s == null ? const EmptyState(icon: Icons.apartment, title: 'No project chosen') : _body(context, ref, s),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, Json s) {
    final g = s['progress'] as Json?;
    final cash = s['money'] as Json?;
    final plan = asDouble(s['planPercent']);
    final percent = asDouble(g?['percent']) ?? plan;
    final value = asDouble(cash?['value']) ?? 0, received = asDouble(cash?['received']) ?? 0;
    final activity = jsonList(s['activity']);
    final id = (s['project'] as Json)['id'];
    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(projectSummaryProvider),
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
        NumberPanel([
          (percent == null ? 'Not started' : '${percent.round()}% done', g == null ? (plan == null ? 'No progress reported yet' : 'From the project plan') : '${projectPhases[g['phase']]}, ${projectHealth[g['status']]!.toLowerCase()}'),
          if (cash != null) (rupees(value), 'Client contract value'),
          if (cash != null) (rupees(received), 'Received'),
        ], progress: (percent ?? 0) / 100),
        if ((g?['note'] as String? ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(g!['note'] as String)),
        if (value > received) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${rupees(value - received)} still to come from the client.', style: soft)),
        if (canUse(ref, 'report:create'))
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: FilledButton(
              onPressed: () => openForm(context, 'Update progress', [
                Field('percent', 'How much is done', kind: FieldKind.slider, initial: g?['percent'] ?? 0),
                Field('phase', 'Stage', kind: FieldKind.choice, required: true, options: projectPhases, initial: g?['phase'] ?? 'design'),
                Field('status', 'How is it going?', kind: FieldKind.choice, required: true, options: projectHealth, initial: g?['status'] ?? 'on_track'),
                const Field('note', 'Note (optional)', max: 1000),
              ], (v) async {
                await ref.read(studioApiProvider).post('/projects/$id/progress', v);
                ref.invalidate(projectSummaryProvider);
              }, save: 'Save progress'),
              child: const Text('Update progress'),
            ),
          ),
        heading('Open'),
        Wrap(spacing: 8, runSpacing: 4, children: [
          for (final (label, route, need) in const [
            ('Tasks', '/tasks', 'task:read'), ('Site reports', '/daily-reports', 'report:read'), ('Drawings', '/drawings', 'drawing:read'), ('Permits', '/permits', 'drawing:read'),
            ('Cost and rules', '/building', 'estimate:read'), ('Vastu review', '/vastu', 'drawing:read'), ('Quotation check', '/quote-checks', 'rfq:read'),
          ])
            if (canUse(ref, need)) ActionChip(label: Text(label), onPressed: () => context.push(route)),
        ]),
        heading('What happened lately'),
        if (activity.isEmpty) const Text('Nothing yet. Site reports, drawings, permits and issues will show here.', style: soft),
        for (final a in activity) RowCard(title: projectEvent(a), detail: [a['by_name'], shortDate(a['at'])].whereType<String>().join(', ')),
      ]),
    );
  }
}
