import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'portfolio_repository.dart';

/// Cross-project portfolio dashboard — headline totals as stat tiles plus a
/// per-project needs-attention breakdown. Read-only PM overview.
class PortfolioScreen extends ConsumerWidget {
  const PortfolioScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final overview = ref.watch(portfolioOverviewProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Portfolio')),
      body: overview.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(portfolioOverviewProvider)),
        data: (o) {
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(portfolioOverviewProvider),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const SectionHeader('Across all projects'),
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  mainAxisExtent: 104 * MediaQuery.textScalerOf(context).scale(1).clamp(1,2),
                  children: [
                    _StatTile(label: 'Projects', value: o.total('projects'), color: BrandColors.secondary, icon: Icons.apartment),
                    _StatTile(label: 'Open issues', value: o.total('openIssues'), color: BrandColors.warning, icon: Icons.report_problem),
                    _StatTile(label: 'Open NCRs', value: o.total('openNcrs'), color: BrandColors.danger, icon: Icons.rule),
                    _StatTile(label: 'Open work orders', value: o.total('openWorkOrders'), color: BrandColors.info, icon: Icons.build_circle),
                    _StatTile(label: 'Overdue WOs', value: o.total('overdueWorkOrders'), color: BrandColors.danger, icon: Icons.schedule),
                    _StatTile(label: 'Warranty expiring', value: o.total('warrantyExpiring'), color: BrandColors.warning, icon: Icons.verified),
                  ],
                ),
                const SizedBox(height: 24),
                const SectionHeader('By project'),
                if (o.byProject.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Text('No active projects.'))
                else
                  ...o.byProject.map((p) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: AppCard(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(p.projectName, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 8),
                              Wrap(spacing: 6, runSpacing: 6, children: [
                                _countPill('${p.openIssues} issues', p.openIssues, BrandColors.warning),
                                _countPill('${p.openNcrs} NCRs', p.openNcrs, BrandColors.danger),
                                _countPill('${p.openWorkOrders} WOs', p.openWorkOrders, BrandColors.info),
                                if (p.overdueWorkOrders > 0)
                                  _countPill('${p.overdueWorkOrders} overdue', p.overdueWorkOrders, BrandColors.danger),
                                if (p.warrantyExpiring > 0)
                                  _countPill('${p.warrantyExpiring} warranty↓', p.warrantyExpiring, BrandColors.warning),
                              ]),
                            ],
                          ),
                        ),
                      )),
                const SizedBox(height: 12),
                Center(
                  child: Text('Looking ahead ${o.horizonDays} days',
                      style: const TextStyle(color: BrandColors.textMuted, fontSize: 12)),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _countPill(String label, int count, Color color) {
    final c = count == 0 ? BrandColors.textMuted : color;
    return StatusPill(label, color: c);
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({required this.label, required this.value, required this.color, required this.icon});
  final String label;
  final int value;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BrandColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: BrandColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: color),
              const Spacer(),
              Text('$value', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: color)),
            ],
          ),
          Text(label, style: const TextStyle(fontSize: 13, color: BrandColors.textMuted, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
