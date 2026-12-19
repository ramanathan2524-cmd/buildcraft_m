import '../org/org_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'assets_repository.dart';

/// Asset detail: meta, live warranty state and the defect log, with a
/// raise-defect action (requires asset:defect; a 403 surfaces as a snackbar).
class AssetDetailScreen extends ConsumerWidget {
  const AssetDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(assetDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Asset')),
      floatingActionButton: detail.hasValue && canUse(ref, 'asset:defect')
          ? FloatingActionButton.extended(
              onPressed: () => _raise(context, ref),
              icon: const Icon(Icons.report),
              label: const Text('Raise defect'),
            )
          : null,
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(assetDetailProvider(id))),
        data: (d) {
          final a = d.asset;
          final warranty = a.withinWarrantyNow;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(assetDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(
                  title: a.name,
                  subtitle: a.location,
                  status: a.status,
                  chips: [
                    if (a.tag != null) StatusPill(a.tag!, icon: Icons.qr_code),
                    StatusPill(a.category),
                    if (warranty == true)
                      StatusPill(
                        a.warrantyDaysLeft != null ? '${a.warrantyDaysLeft}d warranty left' : 'in warranty',
                        color: BrandColors.success,
                        icon: Icons.verified,
                      )
                    else if (warranty == false)
                      const StatusPill('out of warranty', color: BrandColors.textMuted, icon: Icons.history),
                  ],
                  child: a.warrantyEnd != null ? MetaRow('Warranty ends', a.warrantyEnd!.split('T').first) : null,
                ),
                const SizedBox(height: 20),
                const SectionHeader('Defects'),
                if (d.defects.isEmpty)
                  const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Text('No defects logged.'))
                else
                  ...d.defects.map((df) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: AppCard(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(df.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 6),
                              Wrap(spacing: 6, children: [
                                StatusPill(df.severity),
                                StatusPill(df.status),
                                if (df.withinWarranty)
                                  const StatusPill('under warranty', color: BrandColors.success, icon: Icons.verified),
                              ]),
                            ],
                          ),
                        ),
                      )),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _raise(BuildContext context, WidgetRef ref) async {
    final title = TextEditingController();
    final desc = TextEditingController();
    var severity = 'medium';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          scrollable: true,
          title: const Text('Raise defect'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
            TextField(controller: desc, decoration: const InputDecoration(labelText: 'Description')),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: severity,
              decoration: const InputDecoration(labelText: 'Severity'),
              items: const ['low', 'medium', 'high', 'critical']
                  .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                  .toList(),
              onChanged: (v) => setState(() => severity = v ?? severity),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Raise')),
          ],
        ),
      ),
    );
    if (ok != true || title.text.trim().isEmpty) return;
    try {
      await ref.read(assetsRepositoryProvider).raiseDefect(
            id,
            title: title.text.trim(),
            description: desc.text.trim(),
            severity: severity,
          );
      ref.invalidate(assetDetailProvider(id));
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Defect raised')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
