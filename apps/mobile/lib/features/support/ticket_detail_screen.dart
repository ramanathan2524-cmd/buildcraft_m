import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'support_repository.dart';

/// Ticket detail: the request, the conversation, and a reply box.
class TicketDetailScreen extends ConsumerStatefulWidget {
  const TicketDetailScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<TicketDetailScreen> createState() => _TicketDetailScreenState();
}

class _TicketDetailScreenState extends ConsumerState<TicketDetailScreen> {
  final _reply = TextEditingController();
  bool _sending = false;

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _reply.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await ref.read(supportRepositoryProvider).comment(widget.id, text);
      _reply.clear();
      ref.invalidate(ticketDetailProvider(widget.id));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final detail = ref.watch(ticketDetailProvider(widget.id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Ticket')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(ticketDetailProvider(widget.id))),
        data: (d) {
          final t = d.ticket;
          return Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    DetailHeaderCard(
                      title: t.subject,
                      subtitle: t.body,
                      status: t.status,
                      chips: [
                        if (t.number != null) StatusPill('#${t.number}', icon: Icons.tag),
                        StatusPill(t.priority),
                      ],
                    ),
                    const SizedBox(height: 20),
                    const SectionHeader('Conversation'),
                    if (d.comments.isEmpty)
                      const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('No replies yet.'))
                    else
                      ...d.comments.map((c) => Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: AppCard(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (c.internal)
                                    const Padding(
                                      padding: EdgeInsets.only(bottom: 6),
                                      child: StatusPill('internal note', color: BrandColors.warning, icon: Icons.lock),
                                    ),
                                  Text(c.body, style: const TextStyle(fontSize: 14)),
                                ],
                              ),
                            ),
                          )),
                  ],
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
                          controller: _reply,
                          minLines: 1,
                          maxLines: 4,
                          decoration: const InputDecoration(hintText: 'Reply…', border: OutlineInputBorder()),
                        ),
                      ),
                      const SizedBox(width: 8),
                      IconButton.filled(onPressed: _sending ? null : _send, icon: const Icon(Icons.send)),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
