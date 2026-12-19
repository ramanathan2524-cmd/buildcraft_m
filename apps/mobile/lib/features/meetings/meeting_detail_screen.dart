import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import 'meetings_repository.dart';

const _nextStatus = ['open', 'in_progress', 'done', 'cancelled'];

/// Meeting minutes: agenda + action items. Action-item status can be advanced
/// in place (requires meeting:manage; a 403 surfaces as a snackbar).
class MeetingDetailScreen extends ConsumerWidget {
  const MeetingDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(meetingDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Meeting')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(meetingDetailProvider(id))),
        data: (d) {
          final m = d.meeting;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(meetingDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: m.title,
                  subtitle: m.location,
                  status: m.status,
                  chips: [
                    if (m.code != null) StatusPill(m.code!, icon: Icons.tag),
                    if (m.meetingDate != null) StatusPill(m.meetingDate!.split('T').first, icon: Icons.event),
                  ],
                  child: (m.agenda != null && m.agenda!.isNotEmpty)
                      ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const MetaRow('Agenda', ''),
                          Text(m.agenda!, style: const TextStyle(fontSize: 14)),
                        ])
                      : null,
                ),
                const SizedBox(height: 20),
                const SectionHeader('Action items'),
                if (d.actionItems.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text('No action items recorded.'),
                  )
                else
                  ...d.actionItems.map((a) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: AppCard(
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('${a.seq}. ${a.description}',
                                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                    const SizedBox(height: 6),
                                    Wrap(spacing: 6, children: [
                                      StatusPill(a.status),
                                      if (a.assignee != null && a.assignee!.isNotEmpty)
                                        StatusPill(a.assignee!, icon: Icons.person),
                                      if (a.dueDate != null) StatusPill(a.dueDate!.split('T').first, icon: Icons.flag),
                                    ]),
                                  ],
                                ),
                              ),
                              PopupMenuButton<String>(
                                icon: const Icon(Icons.more_vert),
                                onSelected: (s) => _setStatus(context, ref, a, s),
                                itemBuilder: (_) => _nextStatus
                                    .where((s) => s != a.status)
                                    .map((s) => PopupMenuItem(value: s, child: Text('→ ${s.replaceAll('_', ' ')}')))
                                    .toList(),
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
    );
  }

  Future<void> _setStatus(BuildContext context, WidgetRef ref, ActionItem a, String status) async {
    try {
      await ref.read(meetingsRepositoryProvider).setActionStatus(id, a.id, status);
      ref.invalidate(meetingDetailProvider(id));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
