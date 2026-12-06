import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'drawings_repository.dart';
import 'drawing_viewer_screen.dart';

/// A drawing's revision history. Each revision with an attached file opens the
/// viewer; the current (approved) revision is marked.
class DrawingDetailScreen extends ConsumerWidget {
  const DrawingDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(drawingDetailProvider(id));

    return Scaffold(
      appBar: AppBar(title: const Text('Drawing')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(drawingDetailProvider(id))),
        data: (d) {
          final dr = d.drawing;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(drawingDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(title: '${dr.number} · ${dr.title}', subtitle: dr.discipline, status: dr.status),
                const SizedBox(height: 20),
                const SectionHeader('Revisions'),
                if (d.revisions.isEmpty)
                  const Text('No revisions yet.', style: TextStyle(color: BrandColors.textMuted)),
                ...d.revisions.map((r) {
                  final isCurrent = r.id == dr.currentRevisionId;
                  final hasFile = r.mediaAssetId != null;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AppCard(
                      padding: const EdgeInsets.all(14),
                      onTap: hasFile
                          ? () => Navigator.of(context).push(MaterialPageRoute(
                                builder: (_) => DrawingViewerScreen(mediaAssetId: r.mediaAssetId!, title: '${dr.number} rev ${r.revision}'),
                              ))
                          : null,
                      child: Row(
                        children: [
                          Container(
                            width: 40, height: 40,
                            decoration: BoxDecoration(color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(10)),
                            child: Icon(hasFile ? Icons.insert_drive_file_outlined : Icons.description_outlined, size: 20, color: BrandColors.secondary),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(children: [
                                  Text('Rev ${r.revision}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                                  if (isCurrent) const Padding(padding: EdgeInsets.only(left: 8), child: StatusPill('current', color: BrandColors.success)),
                                ]),
                                const SizedBox(height: 4),
                                Text('${r.status}${r.notes != null && r.notes!.isNotEmpty ? ' · ${r.notes}' : ''}',
                                    style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                              ],
                            ),
                          ),
                          hasFile
                              ? const Icon(Icons.chevron_right, color: BrandColors.textMuted)
                              : const Text('no file', style: TextStyle(color: BrandColors.textMuted, fontSize: 12)),
                        ],
                      ),
                    ),
                  );
                }),
              ],
            ),
          );
        },
      ),
    );
  }
}
