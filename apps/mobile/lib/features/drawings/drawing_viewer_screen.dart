import '../../core/ui/ui.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import 'drawings_repository.dart';

/// Views a drawing revision's file. Images render inline (pinch-to-zoom); other
/// formats (PDF, DWG, …) open in the device's external viewer, since the signed
/// URL is short-lived and the OS handles those types best. A fresh signed URL is
/// fetched each time the screen opens.
class DrawingViewerScreen extends ConsumerWidget {
  const DrawingViewerScreen({super.key, required this.mediaAssetId, required this.title});
  final String mediaAssetId;
  final String title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final file = ref.watch(drawingFileProvider(mediaAssetId));
    return Scaffold(
      appBar: WorkspaceBar(
        section: 'Design studio',
        title: Text(title),
        actions: [
          IconButton(
            tooltip: 'Refresh link',
            onPressed: () => ref.invalidate(drawingFileProvider(mediaAssetId)),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: file.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Text(friendlyError(e), textAlign: TextAlign.center),
          ),
        ),
        data: (f) {
          if (f.isImage) {
            return InteractiveViewer(
              minScale: 0.5,
              maxScale: 5,
              child: Center(
                child: Image.network(
                  f.url,
                  fit: BoxFit.contain,
                  loadingBuilder: (c, child, progress) =>
                      progress == null ? child : const Center(child: CircularProgressIndicator()),
                  errorBuilder: (c, e, _) => const Center(child: Text('Failed to load image.')),
                ),
              ),
            );
          }
          // Non-image: offer to open externally.
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.picture_as_pdf_outlined, size: 56, color: Colors.black45),
                  const SizedBox(height: 12),
                  Text(f.filename ?? 'Document', style: const TextStyle(fontWeight: FontWeight.w700)),
                  Text(f.contentType, style: const TextStyle(color: Colors.black54)),
                  const SizedBox(height: 20),
                  FilledButton.icon(
                    onPressed: () => _open(context, f.url),
                    icon: const Icon(Icons.open_in_new),
                    label: const Text('Open file'),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _open(BuildContext context, String url) async {
    final uri = Uri.parse(url);
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('No app available to open this file.')));
    }
  }
}
