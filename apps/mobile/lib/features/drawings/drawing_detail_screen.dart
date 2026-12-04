import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (d) {
          final dr = d.drawing;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(drawingDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text('${dr.number} · ${dr.title}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text('${dr.discipline} · ${dr.status}'),
                const Divider(height: 24),
                const Text('Revisions', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                if (d.revisions.isEmpty) const Text('No revisions yet.'),
                ...d.revisions.map((r) {
                  final isCurrent = r.id == dr.currentRevisionId;
                  final hasFile = r.mediaAssetId != null;
                  return Card(
                    child: ListTile(
                      leading: Icon(hasFile ? Icons.insert_drive_file_outlined : Icons.description_outlined),
                      title: Row(children: [
                        Text('Rev ${r.revision}'),
                        if (isCurrent) const Padding(padding: EdgeInsets.only(left: 8), child: Chip(label: Text('current'), visualDensity: VisualDensity.compact)),
                      ]),
                      subtitle: Text('${r.status}${r.notes != null && r.notes!.isNotEmpty ? ' · ${r.notes}' : ''}'),
                      trailing: hasFile ? const Icon(Icons.chevron_right) : const Text('no file', style: TextStyle(color: Colors.black45)),
                      onTap: hasFile
                          ? () => Navigator.of(context).push(MaterialPageRoute(
                                builder: (_) => DrawingViewerScreen(mediaAssetId: r.mediaAssetId!, title: '${dr.number} rev ${r.revision}'),
                              ))
                          : null,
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
