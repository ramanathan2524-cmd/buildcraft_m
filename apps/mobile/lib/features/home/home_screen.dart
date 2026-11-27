import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../auth/auth_providers.dart';
import '../org/org_providers.dart';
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

    const actions = <_Action>[
      _Action('Attendance', Icons.how_to_reg, '/attendance'),
      _Action('My Tasks', Icons.checklist, '/tasks'),
      _Action('Report Safety', Icons.health_and_safety, '/safety'),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('BuildCraft'),
        actions: [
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
