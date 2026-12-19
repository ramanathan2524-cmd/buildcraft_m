import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'chat_repository.dart';

/// Team chat channel list. Tap a channel to open its thread.
class ChatScreen extends ConsumerWidget {
  const ChatScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final channels = ref.watch(channelsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Chat')),
      body: channels.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(channelsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.forum_outlined,
              title: 'No channels yet',
              message: 'Project and team channels will appear here.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(channelsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final c = list[i];
                return AppCard(
                  onTap: () => context.push('/chat/${c.id}', extra: c.displayName),
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: BrandColors.info.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(
                          c.type == 'direct' ? Icons.person : (c.type == 'project' ? Icons.apartment : Icons.groups),
                          color: BrandColors.info,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(c.displayName, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 3),
                            Text(c.type, style: const TextStyle(color: BrandColors.textMuted, fontSize: 12)),
                          ],
                        ),
                      ),
                      if (c.unread > 0)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: BrandColors.accent, borderRadius: BorderRadius.circular(999)),
                          child: Text('${c.unread}',
                              style: const TextStyle(color: BrandColors.textPrimary, fontWeight: FontWeight.w800, fontSize: 12)),
                        ),
                    ],
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
