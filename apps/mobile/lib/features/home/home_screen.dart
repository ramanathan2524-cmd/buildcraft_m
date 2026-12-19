import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../auth/auth_providers.dart';
import '../org/org_providers.dart';
import '../../core/offline/offline_queue.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';

/// Role-adaptive home. Workers get a focused set of large actions (Attendance,
/// My Tasks, Safety, Issues); other roles also get the engineering / document
/// surfaces, grouped into sections. One app, one navigation that adapts by role
/// (spec §3/§11).
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(activeRoleProvider) ?? 'member';
    final isWorker = role == 'Worker';
    final pending = ref.watch(offlineQueueProvider).pendingCount;

    const field = <_Action>[
      _Action('Attendance', Icons.how_to_reg, '/attendance', BrandColors.secondary),
      _Action('My Tasks', Icons.checklist, '/tasks', BrandColors.info),
      _Action('Report Safety', Icons.health_and_safety, '/safety', BrandColors.danger),
      _Action('Issues', Icons.report_problem, '/issues', BrandColors.warning),
    ];
    const quality = <_Action>[
      _Action('Inspections', Icons.fact_check, '/inspections', BrandColors.secondary),
      _Action('Daily reports', Icons.article, '/daily-reports', BrandColors.info),
      _Action('NCRs', Icons.rule, '/ncrs', BrandColors.danger),
      _Action('Equipment', Icons.precision_manufacturing, '/equipment', BrandColors.warning),
      _Action('Assets', Icons.inventory_2, '/assets', BrandColors.secondary),
      _Action('Meetings', Icons.groups_2, '/meetings', BrandColors.info),
      _Action('Maintenance', Icons.build_circle, '/maintenance', BrandColors.warning),
    ];
    const documents = <_Action>[
      _Action('RFIs', Icons.help_outline, '/rfis', BrandColors.info),
      _Action('Drawings', Icons.architecture, '/drawings', BrandColors.secondary),
      _Action('Submittals', Icons.upload_file, '/submittals', BrandColors.warning),
      _Action('Transmittals', Icons.outgoing_mail, '/transmittals', BrandColors.secondary),
      _Action('RFQs', Icons.request_quote, '/rfqs', BrandColors.info),
      _Action('Handover', Icons.handshake, '/handover', BrandColors.success),
    ];
    // Available to every role, workers included.
    const team = <_Action>[
      _Action('Team chat', Icons.forum, '/chat', BrandColors.info),
      _Action('My leave', Icons.beach_access, '/leave', BrandColors.secondary),
      _Action('Notifications', Icons.notifications, '/notifications', BrandColors.warning),
      _Action('Support', Icons.support_agent, '/support', BrandColors.info),
      _Action('Forms', Icons.dynamic_form, '/forms', BrandColors.secondary),
    ];
    // Manager / approver surfaces.
    const manage = <_Action>[
      _Action('Approvals', Icons.verified_user, '/approvals', BrandColors.success),
      _Action('Portfolio', Icons.dashboard, '/portfolio', BrandColors.secondary),
      _Action('Leads', Icons.handshake_outlined, '/leads', BrandColors.info),
      _Action('Proposals', Icons.description, '/proposals', BrandColors.warning),
      _Action('Planning', Icons.timeline, '/planning', BrandColors.info),
      _Action('Finance', Icons.account_balance_wallet, '/finance', BrandColors.secondary),
      _Action('Reports', Icons.insights, '/reports', BrandColors.info),
    ];

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: () async => ref.invalidate(offlineQueueProvider),
          child: ListView(
            padding: EdgeInsets.zero,
            children: [
              _Header(role: role, pending: pending),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SectionHeader('On site'),
                    _Grid(actions: field, big: isWorker),
                    const SizedBox(height: 24),
                    const SectionHeader('Team & me'),
                    const _Grid(actions: team, big: false),
                    if (!isWorker) ...[
                      const SizedBox(height: 24),
                      const SectionHeader('Quality & field'),
                      const _Grid(actions: quality, big: false),
                      const SizedBox(height: 24),
                      const SectionHeader('Documents & procurement'),
                      const _Grid(actions: documents, big: false),
                      const SizedBox(height: 24),
                      const SectionHeader('Manage'),
                      const _Grid(actions: manage, big: false),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Header extends ConsumerWidget {
  const _Header({required this.role, required this.pending});
  final String role;
  final int pending;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return GradientHeader(
      padding: const EdgeInsets.fromLTRB(20, 16, 12, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(child: BrandLogo(size: 40, onDark: true)),
              _SyncAction(pending: pending),
              IconButton(
                tooltip: 'Sign out',
                color: Colors.white,
                onPressed: () => ref.read(authControllerProvider).signOut(),
                icon: const Icon(Icons.logout),
              ),
            ],
          ),
          const SizedBox(height: 18),
          const Text('Welcome back', style: TextStyle(color: Colors.white70, fontSize: 14, fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          Row(
            children: [
              const Text('Your workspace', style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              const SizedBox(width: 10),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(999)),
                child: Text(role, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Grid extends StatelessWidget {
  const _Grid({required this.actions, required this.big});
  final List<_Action> actions;
  final bool big;

  @override
  Widget build(BuildContext context) {
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 12,
      crossAxisSpacing: 12,
      childAspectRatio: big ? 1.15 : 1.5,
      children: actions.map((a) => _ActionCard(action: a, big: big)).toList(),
    );
  }
}

class _Action {
  const _Action(this.label, this.icon, this.route, this.color);
  final String label;
  final IconData icon;
  final String route;
  final Color color;
}

/// App-bar action that opens the offline outbox, badged with the pending count.
class _SyncAction extends StatelessWidget {
  const _SyncAction({required this.pending});
  final int pending;

  @override
  Widget build(BuildContext context) {
    final button = IconButton(
      tooltip: pending > 0 ? '$pending waiting to sync' : 'Synced',
      color: Colors.white,
      onPressed: () => context.push('/sync'),
      icon: Icon(pending > 0 ? Icons.cloud_upload_outlined : Icons.cloud_done_outlined),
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
    final tile = big ? 60.0 : 46.0;
    return AppCard(
      onTap: () => context.push(action.route),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Container(
            width: tile,
            height: tile,
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  action.color.withValues(alpha: 0.18),
                  action.color.withValues(alpha: 0.08),
                ],
              ),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: action.color.withValues(alpha: 0.18)),
            ),
            child: Icon(action.icon, size: big ? 32 : 24, color: action.color),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Text(action.label,
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: big ? 18 : 15, color: BrandColors.textPrimary)),
              ),
              Icon(Icons.arrow_forward_ios, size: big ? 15 : 12, color: BrandColors.textMuted.withValues(alpha: 0.5)),
            ],
          ),
        ],
      ),
    );
  }
}
