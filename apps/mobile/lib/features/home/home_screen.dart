import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../auth/auth_providers.dart';
import '../org/org_providers.dart';
import '../../core/offline/offline_queue.dart';
import '../../core/theme.dart';

/// Role-adaptive home. Workers get a simplified three-action layout (Attendance,
/// My Tasks, Safety); other roles get the fuller action list. A single app, one
/// navigation that adapts by role (spec §3/§11).
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(activeRoleProvider) ?? 'member';
    final isWorker = role == 'Worker';

    final actions = <_Action>[
      const _Action('Attendance', Icons.how_to_reg, '/attendance'),
      const _Action('My Tasks', Icons.checklist, '/tasks'),
      const _Action('Report Safety', Icons.health_and_safety, '/safety'),
      const _Action('Issues', Icons.report_problem, '/issues'),
      // Engineering / document-control actions are for site engineers / managers,
      // not workers.
      if (!isWorker) ...const [
        _Action('Inspections', Icons.fact_check, '/inspections'),
        _Action('Daily reports', Icons.article, '/daily-reports'),
        _Action('RFIs', Icons.help_outline, '/rfis'),
        _Action('Drawings', Icons.architecture, '/drawings'),
        _Action('Submittals', Icons.upload_file, '/submittals'),
        _Action('NCRs', Icons.rule, '/ncrs'),
        _Action('Transmittals', Icons.outgoing_mail, '/transmittals'),
        _Action('Equipment', Icons.precision_manufacturing, '/equipment'),
        _Action('RFQs', Icons.request_quote, '/rfqs'),
      ],
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('BuildCraft'),
        actions: [
          _SyncAction(pending: ref.watch(offlineQueueProvider).pendingCount),
          IconButton(
            tooltip: 'Sign out',
            onPressed: () => ref.read(authControllerProvider).signOut(),
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Role: $role', style: const TextStyle(color: Colors.black54)),
            const SizedBox(height: 16),
            Expanded(
              child: GridView.count(
                crossAxisCount: 2,
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: isWorker ? 1.0 : 1.3,
                children: actions
                    .map((a) => _ActionCard(action: a, big: isWorker))
                    .toList(),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Action {
  const _Action(this.label, this.icon, this.route);
  final String label;
  final IconData icon;
  final String route;
}

/// App-bar action that opens the offline outbox, badged with the pending count.
class _SyncAction extends StatelessWidget {
  const _SyncAction({required this.pending});
  final int pending;

  @override
  Widget build(BuildContext context) {
    final button = IconButton(
      tooltip: pending > 0 ? '$pending waiting to sync' : 'Sync',
      onPressed: () => context.push('/sync'),
      icon: Icon(pending > 0 ? Icons.cloud_upload : Icons.cloud_done),
    );
    if (pending == 0) return button;
    return Stack(
      alignment: Alignment.center,
      children: [
        button,
        Positioned(
          right: 6,
          top: 8,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
            decoration: BoxDecoration(color: BrandColors.accent, borderRadius: BorderRadius.circular(10)),
            constraints: const BoxConstraints(minWidth: 16),
            child: Text(
              pending > 99 ? '99+' : '$pending',
              textAlign: TextAlign.center,
              style: const TextStyle(color: BrandColors.textPrimary, fontSize: 10, fontWeight: FontWeight.w800),
            ),
          ),
        ),
      ],
    );
  }
}

class _ActionCard extends StatelessWidget {
  const _ActionCard({required this.action, required this.big});
  final _Action action;
  final bool big;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => context.push(action.route),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(action.icon, size: big ? 48 : 36, color: BrandColors.secondary),
              const SizedBox(height: 12),
              Text(action.label,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: big ? 18 : 15)),
            ],
          ),
        ),
      ),
    );
  }
}
