import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/ui.dart';
import 'support_repository.dart';

/// Internal help-desk ticket list. Raise a ticket, tap to view the thread.
class SupportScreen extends ConsumerWidget {
  const SupportScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tickets = ref.watch(ticketsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Support')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _createDialog(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('New ticket'),
      ),
      body: tickets.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(ticketsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.support_agent,
              title: 'No tickets',
              message: 'Raise a ticket and the support team will pick it up.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(ticketsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final t = list[i];
                return AppCard(
                  onTap: () => context.push('/support/${t.id}'),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(t.subject, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 6),
                            Wrap(spacing: 6, children: [
                              if (t.number != null) StatusPill('#${t.number}', icon: Icons.tag),
                              StatusPill(t.priority),
                              StatusPill(t.status),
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
    );
  }

  Future<void> _createDialog(BuildContext context, WidgetRef ref) async {
    final subject = TextEditingController();
    final body = TextEditingController();
    var priority = 'medium';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('New ticket'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
              TextField(controller: body, maxLines: 4, decoration: const InputDecoration(labelText: 'Describe the issue')),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: priority,
                decoration: const InputDecoration(labelText: 'Priority'),
                items: const ['low', 'medium', 'high', 'urgent']
                    .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                    .toList(),
                onChanged: (v) => setState(() => priority = v ?? priority),
              ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Raise')),
          ],
        ),
      ),
    );
    if (ok != true || subject.text.trim().length < 2 || body.text.trim().length < 2) return;
    try {
      await ref.read(supportRepositoryProvider).create(
            subject: subject.text.trim(),
            body: body.text.trim(),
            priority: priority,
          );
      ref.invalidate(ticketsProvider);
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Ticket raised')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
