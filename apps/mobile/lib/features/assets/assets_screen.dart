import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'assets_repository.dart';

/// Asset & equipment register for a project, with live warranty state.
class AssetsScreen extends ConsumerWidget {
  const AssetsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final assets = ref.watch(assetsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Assets')),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: assets.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(assetsProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    icon: Icons.inventory_2,
                    title: 'No assets',
                    message: 'Registered assets for this project will appear here.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(assetsProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final a = list[i];
                      final warranty = a.withinWarrantyNow;
                      return AppCard(
                        onTap: () => context.push('/assets/${a.id}'),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(a.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 6),
                                  Wrap(spacing: 6, children: [
                                    if (a.tag != null) StatusPill(a.tag!, icon: Icons.qr_code),
                                    StatusPill(a.category),
                                    StatusPill(a.status),
                                    if (warranty == true)
                                      const StatusPill('in warranty', color: BrandColors.success, icon: Icons.verified)
                                    else if (warranty == false)
                                      const StatusPill('out of warranty', color: BrandColors.textMuted, icon: Icons.history),
                                  ]),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right),
                          ],
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
