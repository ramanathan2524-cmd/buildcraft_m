import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'handover_repository.dart';

/// Client handover packages for a project. Tap to view contents and, where the
/// package is issued, accept or reject it.
class HandoverScreen extends ConsumerWidget {
  const HandoverScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final packages = ref.watch(handoverProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Handover')),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: packages.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(handoverProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    icon: Icons.handshake,
                    title: 'No handover packages',
                    message: 'Client handover packages for this project will appear here.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(handoverProvider),
                  child: ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      final p = list[i];
                      return AppCard(
                        onTap: () => context.push('/handover/${p.id}'),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(p.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 6),
                                  Wrap(spacing: 6, children: [
                                    if (p.code != null) StatusPill(p.code!, icon: Icons.tag),
                                    StatusPill(p.status),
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
