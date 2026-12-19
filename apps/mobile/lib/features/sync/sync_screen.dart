import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/offline/offline_queue.dart';
import '../../core/offline/queued_op.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';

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
      appBar: WorkspaceBar(section:'Workspace',
        title: const Text('Sync'),
        actions: [
          if (state.flushing)
            const Padding(
              padding: EdgeInsets.all(16),
              child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: BrandColors.primary)),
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
          ? const LoadingState()
          : (pending.isEmpty && rejected.isEmpty)
              ? const EmptyState(icon: Icons.cloud_done, title: 'Everything is synced', message: 'No changes are waiting to upload.')
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (pending.isNotEmpty) ...[
                      SectionHeader('Pending (${pending.length})'),
                      ...pending.map((o) => _OpTile(op: o)),
                    ],
                    if (rejected.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      SectionHeader('Needs attention (${rejected.length})'),
                      ...rejected.map((o) => _OpTile(op: o, onDiscard: () => queue.discard(o.clientOpId))),
                    ],
                  ],
                ),
    );
  }
}

class _OpTile extends StatelessWidget {
  const _OpTile({required this.op, this.onDiscard});
  final QueuedOp op;
  final VoidCallback? onDiscard;

  @override
  Widget build(BuildContext context) {
    final rejected = op.state == OpState.rejected;
    final when = DateFormat.MMMd().add_jm().format(op.createdAt.toLocal());
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AppCard(
        padding: const EdgeInsets.all(14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: (rejected ? BrandColors.danger : BrandColors.info).withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(rejected ? Icons.error_outline : Icons.schedule, color: rejected ? BrandColors.danger : BrandColors.info, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(op.label ?? '${op.method} ${op.path}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text([
                    op.resourceType,
                    when,
                    if (op.attempts > 0) '${op.attempts} attempt${op.attempts == 1 ? '' : 's'}',
                  ].join(' · '), style: const TextStyle(color: BrandColors.textMuted, fontSize: 12)),
                  if (rejected && op.lastError != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(op.lastError!, style: const TextStyle(color: BrandColors.danger, fontSize: 12, fontWeight: FontWeight.w600)),
                    ),
                ],
              ),
            ),
            if (rejected && onDiscard != null)
              IconButton(tooltip: 'Discard', icon: const Icon(Icons.delete_outline, color: BrandColors.textMuted), onPressed: onDiscard),
          ],
        ),
      ),
    );
  }
}
