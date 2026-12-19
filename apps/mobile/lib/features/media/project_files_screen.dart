import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart' show ImagePicker, ImageSource;
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../drawings/drawings_repository.dart';
import '../drawings/drawing_viewer_screen.dart';
import '../org/org_providers.dart';
import 'project_files.dart';

class ProjectFilesScreen extends ConsumerStatefulWidget {
  const ProjectFilesScreen({super.key});
  @override
  ConsumerState<ProjectFilesScreen> createState() => _ProjectFilesState();
}

class _ProjectFilesState extends ConsumerState<ProjectFilesScreen> {
  bool busy = false;
  String? message;
  BannerKind kind = BannerKind.info;
  Future<void> add(String project) async {
    if (busy) return;
    final source = await showModalBottomSheet<String>(
        context: context,
        useSafeArea: true,
        builder: (c) => SafeArea(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
              const ListTile(
                  title: Text('Add to project'),
                  subtitle: Text('Images up to 15 MB · PDFs up to 25 MB')),
              for (final option in [
                ('camera', Icons.photo_camera_outlined, 'Take a site photo'),
                ('library', Icons.photo_library_outlined, 'Select a photo'),
                ('pdf', Icons.picture_as_pdf_outlined, 'Choose a PDF')
              ])
                ListTile(
                    leading: Icon(option.$2),
                    title: Text(option.$3),
                    onTap: () => Navigator.pop(c, option.$1)),
            ])));
    if (!mounted || source == null) return;
    setState(() {
      busy = true;
      message = null;
    });
    try {
      final file = source == 'pdf'
          ? await openFile(acceptedTypeGroups: const [
              XTypeGroup(
                  label: 'PDF',
                  extensions: ['pdf'],
                  mimeTypes: ['application/pdf'],
                  uniformTypeIdentifiers: ['com.adobe.pdf'])
            ])
          : await ImagePicker().pickImage(
              source:
                  source == 'camera' ? ImageSource.camera : ImageSource.gallery,
              requestFullMetadata: false);
      if (file == null || !mounted) return;
      final status =
          await ref.read(projectUploadProvider).upload(project, file);
      if (!mounted) return;
      ref.invalidate(drawingLibraryProvider(project));
      kind = status == 'verified' ? BannerKind.success : BannerKind.info;
      message = status == 'verified'
          ? 'File ready to use.'
          : 'Uploaded. The file will appear here after verification.';
    } catch (e) {
      kind = BannerKind.error;
      message = e is FormatException
          ? e.message
          : 'Could not finish the upload. Check access, storage and connection before trying again.';
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final project = ref.watch(selectedProjectIdProvider);
    final files =
        project == null ? null : ref.watch(drawingLibraryProvider(project));
    ref.listen(
        selectedProjectIdProvider, (_, __) => setState(() => message = null));
    return Scaffold(
        appBar: const WorkspaceBar(
            section: 'Design studio', title: Text('Project files')),
        floatingActionButton: project != null && canUse(ref, 'media:create')
            ? FloatingActionButton.extended(
                onPressed: busy ? null : () => add(project),
                icon: const Icon(Icons.add_photo_alternate_outlined),
                label: Text(busy ? 'Uploading…' : 'Add file'))
            : null,
        body: Column(children: [
          AbsorbPointer(absorbing: busy, child: const ProjectPicker()),
          if (busy) const LinearProgressIndicator(),
          if (message != null)
            Padding(
                padding: const EdgeInsets.all(16),
                child: InlineBanner(message: message!, kind: kind)),
          if (files != null)
            Expanded(
                child: files.when(
                    loading: () => const LoadingState(),
                    error: (e, _) => ErrorStateView(
                        message: '$e',
                        onRetry: () =>
                            ref.invalidate(drawingLibraryProvider(project!))),
                    data: (items) {
                      final rows = items.entries.toList();
                      return RefreshIndicator(
                          onRefresh: () async {
                            ref.invalidate(drawingLibraryProvider(project!));
                          },
                          child: ListView.separated(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding:
                                  const EdgeInsets.fromLTRB(16, 12, 16, 108),
                              itemCount: rows.length + 1,
                              separatorBuilder: (_, __) =>
                                  const SizedBox(height: 10),
                              itemBuilder: (c, i) {
                                if (i == 0) {
                                  return rows.isEmpty
                                      ? const EmptyState(
                                          icon: Icons.folder_open_rounded,
                                          title: 'No verified files yet',
                                          message:
                                              'Approved site photos and PDF documents will appear here.')
                                      : SectionHeader(
                                          'Verified files · ${rows.length}');
                                }
                                final item = rows[i - 1];
                                final pdf =
                                    item.value.toLowerCase().endsWith('.pdf');
                                return AppCard(
                                    onTap: () => Navigator.push(
                                        context,
                                        MaterialPageRoute(
                                            builder: (_) => DrawingViewerScreen(
                                                mediaAssetId: item.key,
                                                title: item.value))),
                                    child: Row(children: [
                                      Icon(
                                          pdf
                                              ? Icons.picture_as_pdf_outlined
                                              : Icons.image_outlined,
                                          color: BrandColors.secondaryDark),
                                      const SizedBox(width: 14),
                                      Expanded(
                                          child: Text(item.value,
                                              style: Theme.of(context)
                                                  .textTheme
                                                  .titleMedium)),
                                      const Icon(Icons.chevron_right_rounded)
                                    ]));
                              }));
                    }))
        ]));
  }
}
