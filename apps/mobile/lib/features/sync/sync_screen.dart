import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/offline/offline_queue.dart';
import '../../core/offline/queued_op.dart';
import '../../core/theme.dart';

/// The offline outbox: mutations the app accepted but may not yet have confirmed
/// with the server. Pending ops replay automatically; this screen lets the user
/// force a sync and clear anything the server permanently rejected.
class SyncScreen extends ConsumerWidget {
  const SyncScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(offlineQueueProvider);
    final queue = ref.read(offlineQueueProvider.notifier);
    final pending = state.pending;
    final rejected = state.rejected;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Sync'),
        actions: [
          if (state.flushing)
            const Padding(
              padding: EdgeInsets.all(16),
              child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)),
            )
          else
            IconButton(
              tooltip: 'Sync now',
              onPressed: pending.isEmpty ? null : () => queue.flush(),
              icon: const Icon(Icons.sync),
            ),
        ],
      ),
      body: !state.hydrated
          ? const Center(child: CircularProgressIndicator())
          : (pending.isEmpty && rejected.isEmpty)
              ? const _AllClear()
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (pending.isNotEmpty) ...[
                      _SectionHeader('Pending (${pending.length})'),
                      ...pending.map((o) => _OpTile(op: o)),
                    ],
                    if (rejected.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      _SectionHeader('Needs attention (${rejected.length})'),
                      ...rejected.map((o) => _OpTile(op: o, onDiscard: () => queue.discard(o.clientOpId))),
                    ],
                  ],
                ),
    );
  }
}

class _AllClear extends StatelessWidget {
  const _AllClear();
  @override
  Widget build(BuildContext context) => const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.cloud_done, size: 48, color: BrandColors.secondary),
            SizedBox(height: 12),
            Text('Everything is synced.'),
          ],
        ),
      );
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(text, style: const TextStyle(fontWeight: FontWeight.w700, color: Colors.black54)),
      );
}

class _OpTile extends StatelessWidget {
  const _OpTile({required this.op, this.onDiscard});
  final QueuedOp op;
  final VoidCallback? onDiscard;

  @override
  Widget build(BuildContext context) {
    final rejected = op.state == OpState.rejected;
    final when = DateFormat.MMMd().add_jm().format(op.createdAt.toLocal());
    return Card(
      child: ListTile(
        leading: Icon(
          rejected ? Icons.error_outline : Icons.schedule,
          color: rejected ? BrandColors.danger : BrandColors.secondary,
        ),
        title: Text(op.label ?? '${op.method} ${op.path}'),
        subtitle: Text([
          op.resourceType,
          when,
          if (op.attempts > 0) '${op.attempts} attempt${op.attempts == 1 ? '' : 's'}',
          if (rejected && op.lastError != null) op.lastError!,
        ].join(' · ')),
        trailing: rejected && onDiscard != null
            ? IconButton(tooltip: 'Discard', icon: const Icon(Icons.delete_outline), onPressed: onDiscard)
            : null,
        isThreeLine: rejected && op.lastError != null,
      ),
    );
  }
}
