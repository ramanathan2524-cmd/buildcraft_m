import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../auth/auth_providers.dart';
import '../org/org_providers.dart';
import '../../core/offline/offline_queue.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';

import '../../core/env.dart';
import '../../core/ui/studio_art.dart';
import '../../core/selected_project.dart';
import '../projects/projects_provider.dart';
import '../tasks/tasks_repository.dart';
import '../notifications/notifications_repository.dart';

class _Tool {
  const _Tool(this.label, this.icon, this.route, this.permission, this.group);
  final String label, route, permission, group;
  final IconData icon;
}

const _tools = [
  _Tool('Attendance', Icons.how_to_reg, '/attendance', 'attendance:create',
      'Fieldwork'),
  _Tool('My Tasks', Icons.checklist, '/tasks', 'task:read', 'Fieldwork'),
  _Tool('Report Safety', Icons.health_and_safety, '/safety', 'safety:create',
      'Fieldwork'),
  _Tool('Issues', Icons.report_problem, '/issues', 'issue:read', 'Fieldwork'),
  _Tool('Inspections', Icons.fact_check, '/inspections', 'inspection:read',
      'Fieldwork'),
  _Tool('Daily reports', Icons.article, '/daily-reports', 'report:read',
      'Fieldwork'),
  _Tool('Quality problems (NCR)', Icons.rule, '/ncrs', 'ncr:read', 'Fieldwork'),
  _Tool('Equipment', Icons.precision_manufacturing, '/equipment',
      'equipment:read', 'Fieldwork'),
  _Tool('Assets', Icons.inventory_2, '/assets', 'asset:read', 'Fieldwork'),
  _Tool('Meetings', Icons.groups_2, '/meetings', 'meeting:read', 'Fieldwork'),
  _Tool('Maintenance', Icons.build_circle, '/maintenance', 'maintenance:read',
      'Fieldwork'),
  _Tool('Project files', Icons.folder_open_rounded, '/files','media:read','Design & delivery'),
  _Tool('Land map', Icons.map_outlined, '/land', 'land:read',
      'Design & delivery'),
  _Tool('Permits', Icons.fact_check_outlined, '/permits', 'drawing:read', 'Design & delivery'),
  _Tool('Vastu review', Icons.explore_outlined, '/vastu', 'drawing:read', 'Design & delivery'),
  _Tool('Cost and rules', Icons.calculate_outlined, '/building', 'estimate:read',
      'Design & delivery'),
  _Tool('Questions (RFI)', Icons.help_outline, '/rfis', 'rfi:read', 'Design & delivery'),
  _Tool('Drawings', Icons.architecture, '/drawings', 'drawing:read',
      'Design & delivery'),
  _Tool('Submittals', Icons.upload_file, '/submittals', 'submittal:read',
      'Design & delivery'),
  _Tool('Transmittals', Icons.outgoing_mail, '/transmittals',
      'transmittal:read', 'Design & delivery'),
  _Tool('Quote requests (RFQ)', Icons.request_quote, '/rfqs', 'rfq:read', 'Design & delivery'),
  _Tool('Handover', Icons.handshake, '/handover', 'handover:read',
      'Design & delivery'),
  _Tool('Team chat', Icons.forum, '/chat', 'chat:read', 'Team'),
  _Tool('My leave', Icons.beach_access, '/leave', 'leave:request', 'Team'),
  _Tool('Support', Icons.support_agent, '/support', 'ticket:read', 'Team'),
  _Tool('Forms', Icons.dynamic_form, '/forms', 'form:read', 'Team'),
  _Tool('Approvals', Icons.verified_user, '/approvals', 'approval:read',
      'Management'),
  _Tool('Project overview', Icons.apartment, '/project', 'project:read', 'Management'),
  _Tool('Quotation check', Icons.price_check, '/quote-checks', 'rfq:read', 'Management'),
  _Tool('Vendor scores', Icons.storefront_outlined, '/vendors', 'po:read', 'Management'),
  _Tool('Investors', Icons.savings_outlined, '/investors', 'investor:read', 'Management'),
  _Tool('Property radar', Icons.travel_explore, '/properties', 'land:manage', 'Management'),
  _Tool('Portfolio', Icons.dashboard, '/portfolio', 'portfolio:read',
      'Management'),
  _Tool('Leads', Icons.handshake_outlined, '/leads', 'lead:read', 'Management'),
  _Tool('Proposals', Icons.description, '/proposals', 'proposal:read',
      'Management'),
  _Tool('Planning', Icons.timeline, '/planning', 'schedule:read', 'Management'),
  _Tool('Finance', Icons.account_balance_wallet, '/finance', 'finance:read',
      'Management'),
  _Tool('Reports', Icons.insights, '/reports', 'portfolio:read', 'Management'),
];

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});
  @override
  ConsumerState<HomeScreen> createState() => _HomeState();
}

class _HomeState extends ConsumerState<HomeScreen> {
  int tab = 0;
  String query = '';
  void select(int value) => setState(() {
        tab = value;
        query = '';
      });

  @override
  Widget build(BuildContext context) {
    final role = Env.preview ? 'Preview' : ref.watch(activeRoleProvider);
    final pending = ref.watch(offlineQueueProvider).pendingCount;
    final unread = Env.preview || role == null
        ? 0
        : ref
                .watch(notificationsProvider)
                .valueOrNull
                ?.where((n) => !n.isRead)
                .length ??
            0;
    final access = ref.watch(permissionsProvider);
    final tools = _tools
        .where((t) =>
            Env.preview || access.valueOrNull?.contains(t.permission) == true)
        .toList();
    final roleName = role?.replaceAllMapped(
            RegExp(r'([a-z])([A-Z])'), (m) => '${m[1]} ${m[2]}') ??
        'Workspace';
    final order = switch (role) {
      'Worker' => [
          '/attendance',
          '/tasks',
          '/safety',
          '/issues',
          '/drawings',
          '/rfis'
        ],
      'Client' => [
          '/handover',
          '/daily-reports',
          '/inspections',
          '/rfis',
          '/assets',
          '/forms'
        ],
      _ => [
          '/project',
          '/drawings',
          '/rfis',
          '/tasks',
          '/inspections',
          '/meetings'
        ],
    };
    final quick = [
      for (final url in order) ...tools.where((t) => t.route == url)
    ];
    final visible = tools
        .where((t) => '${t.label} ${t.group}'.toLowerCase().contains(query))
        .toList();
    final ready = Env.preview || role != null;
    return Scaffold(
      bottomNavigationBar: NavigationBar(
          height: 70,
          selectedIndex: tab,
          onDestinationSelected: select,
          backgroundColor: Colors.white,
          indicatorColor: const Color(0xffD5EBDE),
          destinations: const [
            NavigationDestination(
                icon: Icon(Icons.home_outlined),
                selectedIcon: Icon(Icons.home_rounded),
                label: 'Home'),
            NavigationDestination(
                icon: Icon(Icons.grid_view_outlined),
                selectedIcon: Icon(Icons.grid_view_rounded),
                label: 'Tools'),
            NavigationDestination(
                icon: Icon(Icons.person_outline),
                selectedIcon: Icon(Icons.person),
                label: 'Account'),
          ]),
      body: SafeArea(
          child: Center(
              child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 750),
        child: RefreshIndicator(
            onRefresh: () async {
              ref.invalidate(onboardingProvider);
              ref.invalidate(permissionsProvider);
              ref.invalidate(projectsProvider);
              ref.invalidate(myTasksProvider);
              ref.invalidate(notificationsProvider);
            },
            child: ListView(
                key: ValueKey(tab),
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 28),
                children: [
                  Row(children: [
                    const Expanded(
                        child: Align(
                            alignment: Alignment.centerLeft,
                            child: FittedBox(child: BrandLogo(size: 35)))),
                    IconButton(
                        tooltip: 'Sync queue',
                        onPressed: () => context.push('/sync'),
                        icon: Badge.count(
                            count: pending,
                            isLabelVisible: pending > 0,
                            child: const Icon(Icons.cloud_done_outlined))),
                    IconButton(
                        tooltip: 'Notifications',
                        onPressed: () => context.push('/notifications'),
                        icon: Badge.count(
                            count: unread,
                            isLabelVisible: unread > 0,
                            child:
                                const Icon(Icons.notifications_none_rounded))),
                  ]),
                  const SizedBox(height: 16),
                  if (tab == 2) ...[
                    Text('Account',
                        style: Theme.of(context).textTheme.headlineMedium),
                    const SizedBox(height: 18),
                    Card(
                        child: Column(children: [
                      ListTile(
                          leading: const Icon(Icons.badge_outlined),
                          title: Text(roleName),
                          subtitle: const Text('Primary role')),
                      ListTile(
                          leading: const Icon(Icons.cloud_upload_outlined),
                          title: const Text('Offline queue'),
                          subtitle: Text('$pending waiting to sync'),
                          onTap: () => context.push('/sync')),
                      if (canUse(ref, 'project:create'))
                        ListTile(
                            leading: const Icon(Icons.add_business),
                            title: const Text('New project'),
                            onTap: () => context.push('/projects/new')),
                      if (canUse(ref, 'membership:administer'))
                        ListTile(
                            leading: const Icon(Icons.person_add_alt),
                            title: const Text('Invite to project'),
                            onTap: () => context.push('/projects/invite')),
                      if (!Env.preview)
                        ListTile(
                            leading: const Icon(Icons.logout),
                            title: const Text('Sign out'),
                            onTap: () =>
                                ref.read(authControllerProvider).signOut()),
                    ])),
                  ] else if (!Env.preview &&
                      (ref.watch(onboardingProvider).hasError ||
                          access.hasError))
                    ErrorStateView(
                        message: 'Could not load workspace access.',
                        onRetry: () {
                          ref.invalidate(onboardingProvider);
                          ref.invalidate(permissionsProvider);
                        })
                  else if (!ready || (!Env.preview && access.isLoading))
                    const LoadingState()
                  else if (tab == 1) ...[
                    Text('All tools',
                        style: Theme.of(context).textTheme.headlineMedium),
                    const SizedBox(height: 16),
                    TextField(
                        onChanged: (v) =>
                            setState(() => query = v.trim().toLowerCase()),
                        decoration: const InputDecoration(
                            prefixIcon: Icon(Icons.search),
                            hintText: 'Search tools or categories')),
                    if (visible.isEmpty)
                      const EmptyState(
                          icon: Icons.search_off,
                          title: 'No matching tools',
                          message: 'Try another search or check your access.'),
                    for (final group
                        in visible.map((t) => t.group).toSet()) ...[
                      const SizedBox(height: 22),
                      SectionHeader(group),
                      Card(
                          child: Column(children: [
                        for (final t in visible.where((t) => t.group == group))
                          ListTile(
                              leading: Icon(t.icon),
                              title: Text(t.label),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => context.push(t.route))
                      ])),
                    ],
                  ] else ...[
                    _ProjectBanner(roleName),
                    if (!Env.preview &&
                        canUse(ref, 'project:create') &&
                        ref.watch(projectsProvider).valueOrNull?.isEmpty ==
                            true)
                      Padding(
                          padding: const EdgeInsets.only(top: 12),
                          child: FilledButton.icon(
                              onPressed: () => context.push('/projects/new'),
                              icon: const Icon(Icons.add),
                              label: const Text('Create your first project'))),
                    const SizedBox(height: 18),
                    Row(children: [
                      Expanded(
                          child: Text('Quick access',
                              style: Theme.of(context).textTheme.titleLarge)),
                      TextButton(
                          onPressed: () => select(1),
                          child: const Text('All tools'))
                    ]),
                    const SizedBox(height: 6),
                    LayoutBuilder(builder: (context, box) {
                      final columns = box.maxWidth > 580
                          ? 6
                          : box.maxWidth < 290 ||
                                  MediaQuery.textScalerOf(context).scale(14) >
                                      18
                              ? 2
                              : 3;
                      return Wrap(spacing: 10, runSpacing: 10, children: [
                        for (final tool
                            in (quick.isEmpty ? tools.take(6) : quick))
                          SizedBox(
                              width:
                                  (box.maxWidth - 10 * (columns - 1)) / columns,
                              child: Card(
                                  clipBehavior: Clip.antiAlias,
                                  child: InkWell(
                                    onTap: () => context.push(tool.route),
                                    child: Padding(
                                        padding: const EdgeInsets.symmetric(
                                            vertical: 17, horizontal: 3),
                                        child: Column(children: [
                                          Icon(tool.icon,
                                              size: 26,
                                              color: BrandColors.secondaryDark),
                                          const SizedBox(height: 9),
                                          Text(tool.label,
                                              textAlign: TextAlign.center,
                                              style: const TextStyle(
                                                  fontSize: 13,
                                                  fontWeight: FontWeight.w700)),
                                        ])),
                                  ))),
                      ]);
                    }),
                    if (!Env.preview &&
                        access.valueOrNull?.contains('task:read') == true)
                      const _Tasks(),
                    const SizedBox(height: 20),
                    if (tools.any((t) => t.route == '/chat'))
                      Card(
                          child: ListTile(
                              leading: const Icon(Icons.forum_outlined),
                              title: const Text('Team chat'),
                              trailing: const Icon(Icons.arrow_forward_rounded),
                              onTap: () => context.push('/chat'))),
                  ],
                ])),
      ))),
    );
  }
}

class _ProjectBanner extends ConsumerWidget {
  const _ProjectBanner(this.role);
  final String role;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final projects = Env.preview
        ? const AsyncData<List<Project>>([])
        : ref.watch(projectsProvider);
    final list = projects.valueOrNull ?? [];
    final id = ref.watch(selectedProjectIdProvider);
    final project =
        list.where((p) => p.id == id).firstOrNull ?? list.firstOrNull;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
          color: BrandColors.primary, borderRadius: BorderRadius.circular(24)),
      child: Stack(children: [
        const Positioned(
            right: -10,
            bottom: 0,
            width: 164,
            height: 176,
            child: CustomPaint(painter: StudioArt())),
        Padding(
            padding: const EdgeInsets.fromLTRB(19, 21, 0, 18),
            child: FractionallySizedBox(
                widthFactor: .64,
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(role.toUpperCase(),
                          style: const TextStyle(
                              color: BrandColors.accent,
                              letterSpacing: 1.3,
                              fontWeight: FontWeight.w800,
                              fontSize: 11)),
                      const SizedBox(height: 14),
                      Text(
                          project?.name ??
                              (Env.preview
                                  ? 'Project studio'
                                  : projects.isLoading
                                      ? 'Loading…'
                                      : projects.hasError
                                          ? 'Projects unavailable'
                                          : 'No assigned projects'),
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context)
                              .textTheme
                              .headlineSmall
                              ?.copyWith(color: Colors.white)),
                      const SizedBox(height: 15),
                      if (list.length > 1)
                        TextButton.icon(
                            style: TextButton.styleFrom(
                                backgroundColor: Colors.white,
                                foregroundColor: BrandColors.primary),
                            icon: const Icon(Icons.unfold_more, size: 18),
                            label: const Text('Switch project'),
                            onPressed: () async {
                              final choice = await showModalBottomSheet<String>(
                                  context: context,
                                  showDragHandle: true,
                                  useSafeArea: true,
                                  builder: (c) => SafeArea(
                                          child: ListView(
                                              shrinkWrap: true,
                                              children: [
                                            const ListTile(
                                                title: Text('Your projects')),
                                            for (final p in list)
                                              ListTile(
                                                  title: Text(p.name),
                                                  selected: p.id == project?.id,
                                                  trailing: p.id == project?.id
                                                      ? const Icon(Icons.check)
                                                      : null,
                                                  onTap: () =>
                                                      Navigator.pop(c, p.id)),
                                          ])));
                              if (context.mounted && choice != null) {
                                ref
                                    .read(selectedProjectIdProvider.notifier)
                                    .state = choice;
                              }
                            })
                      else
                        Text(
                            Env.preview
                                ? 'Preview mode'
                                : project == null
                                    ? 'Pull down to refresh'
                                    : 'Assigned project',
                            style: const TextStyle(color: Colors.white70)),
                    ]))),
      ]),
    );
  }
}

class _Tasks extends ConsumerWidget {
  const _Tasks();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tasks = ref.watch(myTasksProvider);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const SizedBox(height: 20),
      const SectionHeader('My tasks across projects'),
      tasks.when(
          loading: () => const LinearProgressIndicator(),
          error: (_, __) => TextButton(
              onPressed: () => ref.invalidate(myTasksProvider),
              child: const Text('Retry tasks')),
          data: (items) {
            final open = items
                .where((t) => !['done', 'verified', 'cancelled', 'canceled']
                    .contains(t.status))
                .toList();
            return Card(
                child: Column(children: [
              if (open.isEmpty)
                const ListTile(
                    leading: Icon(Icons.task_alt),
                    title: Text('No open tasks')),
              for (final t in open.take(3))
                ListTile(
                    title: Text(t.title),
                    subtitle: Text(t.status.replaceAll('_', ' ')),
                    leading: const Icon(Icons.radio_button_unchecked),
                    onTap: () => context.push('/tasks/${t.id}/comments',
                        extra: t.title)),
              if (open.length > 3)
                TextButton(
                    onPressed: () => context.push('/tasks'),
                    child: Text('View all ${open.length} open tasks')),
            ]));
          }),
    ]);
  }
}
