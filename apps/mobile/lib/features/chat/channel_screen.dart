import '../../core/env.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/supabase_client.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'chat_repository.dart';

/// A single channel's message thread with a composer. Marks the channel read on
/// open. Own messages are right-aligned.
class ChannelScreen extends ConsumerStatefulWidget {
  const ChannelScreen({super.key, required this.channelId, this.title});
  final String channelId;
  final String? title;

  @override
  ConsumerState<ChannelScreen> createState() => _ChannelScreenState();
}

class _ChannelScreenState extends ConsumerState<ChannelScreen> {
  final _composer = TextEditingController();
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    // Best-effort read receipt once the thread is opened.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(chatRepositoryProvider).markRead(widget.channelId).catchError((_) {});
    });
  }

  @override
  void dispose() {
    _composer.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await ref.read(chatRepositoryProvider).post(widget.channelId, text);
      _composer.clear();
      ref.invalidate(messagesProvider(widget.channelId));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final messages = ref.watch(messagesProvider(widget.channelId));
    final me = Env.configured ? supabase.auth.currentUser?.id : null;

    return Scaffold(
      appBar: WorkspaceBar(section:'Team', title: Text(widget.title ?? 'Channel')),
      body: Column(
        children: [
          Expanded(
            child: messages.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(
                message: '$e',
                onRetry: () => ref.invalidate(messagesProvider(widget.channelId)),
              ),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    icon: Icons.chat_bubble_outline,
                    title: 'No messages yet',
                    message: 'Say hello to get the conversation started.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => ref.invalidate(messagesProvider(widget.channelId)),
                  child: ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: list.length,
                    itemBuilder: (context, i) {
                      final m = list[i];
                      final mine = me != null && m.senderId == me;
                      return Align(
                        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.75),
                          decoration: BoxDecoration(
                            color: mine ? BrandColors.secondary : BrandColors.surfaceMuted,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Text(
                            m.body,
                            style: TextStyle(color: mine ? Colors.white : BrandColors.textPrimary, fontSize: 15),
                          ),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _composer,
                      minLines: 1,
                      maxLines: 4,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: const InputDecoration(hintText: 'Message…', border: OutlineInputBorder()),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: _sending ? null : _send,
                    icon: const Icon(Icons.send),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
