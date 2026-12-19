import '../org/org_providers.dart';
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
    final mayApprove = canUse(ref, 'drawing:approve');

    return Scaffold(
      appBar: const WorkspaceBar(section: 'Design studio', title: Text('Drawing')),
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
                SectionHeader('Revisions',
                    trailing: canUse(ref, 'drawing:create')
                        ? TextButton.icon(
                            icon: const Icon(Icons.add),
                            label: const Text('New revision'),
                            onPressed: () => showModalBottomSheet<void>(
                                  context: context,
                                  isScrollControlled: true,
                                  useSafeArea: true,
                                  builder: (_) => _RevisionForm(dr),
                                ))
                        : null),
                if (d.revisions.isEmpty)
                  const EmptyState(
                      icon: Icons.layers_outlined,
                      title: 'No revisions yet',
                      message: 'The history for this sheet will appear here.'),
                ...d.revisions.reversed.map((r) {
                  final isCurrent = r.id == dr.currentRevisionId;
                  final hasFile = r.mediaAssetId != null;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AppCard(
                      padding: const EdgeInsets.all(14),
                      onTap: hasFile
                          ? () => Navigator.of(context).push(MaterialPageRoute(
                                builder: (_) => DrawingViewerScreen(
                                    mediaAssetId: r.mediaAssetId!, title: '${dr.number} rev ${r.revision}'),
                              ))
                          : null,
                      child: Row(
                        children: [
                          Container(
                            width: 40,
                            height: 40,
                            decoration: BoxDecoration(
                                color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(10)),
                            child: Icon(hasFile ? Icons.insert_drive_file_outlined : Icons.description_outlined,
                                size: 20, color: BrandColors.secondary),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Wrap(spacing: 4, runSpacing: 4, children: [
                                  Text('Rev ${r.revision}',
                                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                                  if (isCurrent)
                                    const Padding(
                                        padding: EdgeInsets.only(left: 8),
                                        child: StatusPill('current', color: BrandColors.success)),
                                ]),
                                const SizedBox(height: 4),
                                Text('${r.status}${r.notes != null && r.notes!.isNotEmpty ? ' · ${r.notes}' : ''}',
                                    style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                              ],
                            ),
                          ),
                          if (mayApprove && (r.status == 'draft' || r.status == 'submitted'))
                            IconButton(
                                tooltip: 'Approve revision',
                                icon: const Icon(Icons.verified_outlined),
                                onPressed: () async {
                                  final yes = await showDialog<bool>(
                                      context: context,
                                      builder: (c) => AlertDialog(
                                              title: Text('Approve revision ${r.revision}?'),
                                              content: const Text(
                                                  'This will replace the current approved revision for this drawing.'),
                                              actions: [
                                                TextButton(
                                                    onPressed: () => Navigator.pop(c, false),
                                                    child: const Text('Cancel')),
                                                FilledButton(
                                                    onPressed: () => Navigator.pop(c, true),
                                                    child: const Text('Approve'))
                                              ]));
                                  if (yes != true || !context.mounted) return;
                                  try {
                                    await ref.read(drawingsRepositoryProvider).approve(id, r.id);
                                    if (!context.mounted) return;
                                    ref.invalidate(drawingDetailProvider(id));
                                    ref.invalidate(drawingsProvider);
                                  } catch (e) {
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(SnackBar(content: Text(friendlyError(e))));
                                    }
                                  }
                                }),
                          hasFile
                              ? const Icon(Icons.chevron_right, color: BrandColors.textMuted)
                              : const Text('no file',
                                  style: TextStyle(color: BrandColors.textMuted, fontSize: 12)),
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

class _RevisionForm extends ConsumerStatefulWidget {
  const _RevisionForm(this.drawing);
  final Drawing drawing;
  @override
  ConsumerState<_RevisionForm> createState() => _RevisionState();
}

class _RevisionState extends ConsumerState<_RevisionForm> {
  String code = '', notes = '';
  String? fileId, error;
  bool busy = false;
  Future<void> save() async {
    if (code.trim().isEmpty) {
      setState(() => error = 'Enter a revision code.');
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await ref.read(drawingsRepositoryProvider).revise(widget.drawing.id, code.trim(), notes.trim(), fileId);
      if (!mounted) return;
      ref.invalidate(drawingDetailProvider(widget.drawing.id));
      ref.invalidate(drawingsProvider);
      Navigator.pop(context);
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final library = canUse(ref, 'media:read') ? ref.watch(drawingLibraryProvider(widget.drawing.projectId)) : null;
    return SafeArea(
        child: SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(22, 0, 22, MediaQuery.viewInsetsOf(context).bottom + 20),
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              SectionHeader(widget.drawing.number),
              Text('New revision', style: Theme.of(context).textTheme.headlineSmall),
              const SizedBox(height: 20),
              TextField(
                  maxLength: 20,
                  onChanged: (v) => code = v,
                  decoration: const InputDecoration(labelText: 'Revision code', hintText: 'P01')),
              TextField(
                  minLines: 2,
                  maxLines: 4,
                  maxLength: 1000,
                  onChanged: (v) => notes = v,
                  decoration: const InputDecoration(labelText: 'What changed?')),
              if (library != null)
                library.when(
                    loading: () => const LinearProgressIndicator(),
                    error: (_, __) => TextButton(
                        onPressed: () => ref.invalidate(drawingLibraryProvider(widget.drawing.projectId)),
                        child: const Text('Retry loading project files')),
                    data: (files) => files.isEmpty
                        ? const Text('No verified files available. You can save this revision without a file.')
                        : DropdownButtonFormField<String>(
                            isExpanded: true,
                            decoration: const InputDecoration(labelText: 'Verified project file'),
                            initialValue: fileId ?? '',
                            items: [
                              const DropdownMenuItem(value: '', child: Text('No file')),
                              for (final entry in files.entries)
                                DropdownMenuItem(
                                    value: entry.key, child: Text(entry.value, overflow: TextOverflow.ellipsis))
                            ],
                            onChanged: (v) => fileId = v == '' ? null : v,
                          )),
              if (error != null) InlineBanner(message: error!, kind: BannerKind.error),
              const SizedBox(height: 18),
              FilledButton(onPressed: busy ? null : save, child: Text(busy ? 'Saving…' : 'Save revision')),
            ])));
  }
}
