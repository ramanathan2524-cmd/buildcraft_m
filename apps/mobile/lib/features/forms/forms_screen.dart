import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/ui.dart';
import 'forms_repository.dart';

/// Custom form templates. Tap a published form to fill and submit it.
class FormsScreen extends ConsumerWidget {
  const FormsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final forms = ref.watch(formsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Forms')),
      body: forms.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(formsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
              icon: Icons.dynamic_form,
              title: 'No forms',
              message: 'Published forms will appear here to fill in.',
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(formsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final f = list[i];
                final published = f.status == 'published';
                return AppCard(
                  onTap: published ? () => context.push('/forms/${f.id}') : null,
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(f.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            if (f.description != null && f.description!.isNotEmpty) ...[
                              const SizedBox(height: 2),
                              Text(f.description!, maxLines: 2, overflow: TextOverflow.ellipsis),
                            ],
                            const SizedBox(height: 8),
                            Wrap(spacing: 6, children: [
                              StatusPill(f.status),
                              StatusPill('${f.fields.length} fields', icon: Icons.list_alt),
                            ]),
                          ],
                        ),
                      ),
                      if (published) const Icon(Icons.chevron_right),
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
}
