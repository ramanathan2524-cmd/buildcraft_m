import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import 'reports_repository.dart';

/// Report snapshot detail: renders the captured payload's top-level figures as
/// label/value rows (nested structures are summarised).
class ReportDetailScreen extends ConsumerWidget {
  const ReportDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final report = ref.watch(reportDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Business', title: Text('Report')),
      body: report.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(reportDetailProvider(id))),
        data: (r) {
          final entries = r.payload.entries.toList();
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              DetailHeaderCard(
                title: r.source.replaceAll('_', ' '),
                subtitle: r.generatedAt.isNotEmpty ? 'Generated ${r.generatedAt.split('T').first}' : null,
              ),
              const SizedBox(height: 16),
              AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: entries.map((e) => MetaRow(e.key, _fmt(e.value))).toList(),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  String _fmt(dynamic v) {
    if (v == null) return '—';
    if (v is num || v is bool || v is String) return '$v';
    if (v is List) return '${v.length} item(s)';
    if (v is Map) return '${v.length} field(s)';
    return '$v';
  }
}
