import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/env.dart';
import '../../core/supabase_client.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../org/org_providers.dart';
import 'chat_repository.dart';

/// Team chat channel list. Tap a channel to open its thread.
class ChatScreen extends ConsumerWidget {
  const ChatScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final channels = ref.watch(channelsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Chat')),
      floatingActionButton: canUse(ref, 'chat:manage')
          ? FloatingActionButton.extended(
              onPressed: () => showDialog<void>(context: context, builder: (_) => const _NewChat()),
              icon: const Icon(Icons.add_comment_outlined),
              label: const Text('New chat'))
          : null,
      body: channels.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(channelsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.forum_outlined,
              title: 'No channels yet',
              message: 'Chats you are added to appear here.',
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

class _NewChat extends ConsumerStatefulWidget {
  const _NewChat();
  @override
  ConsumerState<_NewChat> createState() => _NewChatState();
}

class _NewChatState extends ConsumerState<_NewChat> {
  final _name = TextEditingController();
  final _members = <String>{};
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    final name = _name.text.trim();
    if (name.isEmpty) return setState(() => _error = 'Enter a name.');
    setState(() => _saving = true);
    try {
      final id = await ref.read(chatRepositoryProvider).createChannel(name, _members.toList());
      ref.invalidate(channelsProvider);
      if (!mounted) return;
      final router = GoRouter.of(context);
      Navigator.pop(context);
      router.push('/chat/$id', extra: name);
    } catch (e) {
      if (mounted) setState(() { _saving = false; _error = apiReason(e) ?? friendlyError(e); });
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = Env.configured ? supabase.auth.currentUser?.id : null; // the creator joins automatically
    final people = (ref.watch(chatPeopleProvider).valueOrNull ?? const <ChatPerson>[]).where((p) => p.id != me).toList();
    return AlertDialog(
      title: const Text('New chat'),
      content: SizedBox(
        width: 360,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: _name, maxLength: 120, decoration: InputDecoration(labelText: 'Name', errorText: _error)),
          Flexible(
            child: ListView(shrinkWrap: true, children: [
              for (final p in people)
                CheckboxListTile(
                  dense: true,
                  value: _members.contains(p.id),
                  title: Text(p.name),
                  onChanged: (on) => setState(() => on == true ? _members.add(p.id) : _members.remove(p.id)),
                ),
            ]),
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(onPressed: _saving ? null : _create, child: const Text('Create chat')),
      ],
    );
  }
}
