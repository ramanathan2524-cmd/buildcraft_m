import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import '../land/land_repository.dart' show rupees;
import '../org/org_providers.dart';
import 'studio_common.dart';

const _path = '/vendor-scores';
const _marks = {'quality': 'Quality', 'timing': 'On time', 'price': 'Price', 'service': 'Service'};
const _words = {'5': 'Very good', '4': 'Good', '3': 'Fair', '2': 'Poor', '1': 'Very poor'};
String _one(num n) => plain(num.parse(n.toStringAsFixed(1)));

class VendorsScreen extends ConsumerStatefulWidget {
  const VendorsScreen({super.key});
  @override
  ConsumerState<VendorsScreen> createState() => _VendorsScreenState();
}

class _VendorsScreenState extends ConsumerState<VendorsScreen> {
  String _query = '';
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: const WorkspaceBar(section: 'Management', title: Text('Vendor scores')),
        body: SafeArea(
          child: StudioBody(
            value: ref.watch(studioListProvider(_path)),
            onRefresh: () => ref.invalidate(studioListProvider(_path)),
            builder: (all) {
              if (all.isEmpty) return const [EmptyState(icon: Icons.storefront_outlined, title: 'No vendors yet', message: 'Add vendors on the web, under Procurement.')];
              final shown = all.where((v) => (v['name'] as String).toLowerCase().contains(_query)).toList();
              return [
                TextField(onChanged: (v) => setState(() => _query = v.trim().toLowerCase()), decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Find a vendor')),
                const SizedBox(height: 12),
                if (shown.isEmpty) const Text('No vendor with that name.', style: soft),
                for (final v in shown)
                  RowCard(
                    title: v['name'] as String,
                    detail: v['orders'] == 0 ? 'No orders yet' : '${v['orders']} order${v['orders'] == 1 ? '' : 's'}, ${rupees(asDouble(v['ordered_value'])!)}',
                    trailing: _pill(asDouble(v['rating'])),
                    onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => _VendorScreen(id: v['id'] as String))),
                  ),
              ];
            },
          ),
        ),
      );
}

Widget _pill(double? r) => StatusPill(r == null ? 'Not rated' : '${_one(r)} of 5', color: r == null ? Colors.blueGrey : r >= 4 ? good : r >= 2.5 ? warn : bad);

class _VendorScreen extends ConsumerWidget {
  const _VendorScreen({required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(studioListProvider(_path)).valueOrNull?.where((x) => x['id'] == id).firstOrNull;
    final ratingsPath = '$_path/$id/ratings';
    final ratings = ref.watch(studioListProvider(ratingsPath));
    if (v == null) return const Scaffold(appBar: WorkspaceBar(section: 'Vendor scores', title: Text('Vendor')), body: LoadingState());
    void refresh() {
      ref.invalidate(studioListProvider(_path));
      ref.invalidate(studioListProvider(ratingsPath));
    }

    final delivered = asDouble(v['received_pct']), days = asDouble(v['first_delivery_days']), above = asDouble(v['above_lowest_pct']);
    final facts = [
      if (delivered != null) Fact('Delivered so far', '${delivered.round()}% of what was ordered'),
      if (days != null) Fact('First delivery after', '${_one(days)} days'),
      if (v['invited'] != 0) Fact('Quotations sent', '${v['quoted']} of ${v['invited']} asked'),
      if (v['quoted'] != 0) Fact('Quotations won', '${v['won']}'),
      if (above != null) Fact('Usual price', above < 0.5 ? 'The lowest' : '${above.round()}% above the lowest'),
    ];
    return Scaffold(
      appBar: WorkspaceBar(section: 'Vendor scores', title: Text(v['name'] as String, overflow: TextOverflow.ellipsis)),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          Row(children: [Expanded(child: Text(v['phone'] as String? ?? 'No phone number', style: soft)), _pill(asDouble(v['rating']))]),
          const SizedBox(height: 12),
          AppCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (facts.isEmpty) const Text('No orders or quotations to learn from yet.', style: soft),
              ...facts,
              if (v['rating'] != null)
                for (final m in _marks.entries) Fact(m.value, '${_one(asDouble(v[m.key])!)} of 5'),
            ]),
          ),
          if (canUse(ref, 'grn:create'))
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: FilledButton(
                onPressed: () => openForm(context, 'Rate this vendor', [
                  for (final m in _marks.entries) Field(m.key, m.value, kind: FieldKind.choice, options: _words, required: true),
                  const Field('note', 'Note (optional)', max: 1000),
                ], (x) async {
                  await ref.read(studioApiProvider).post(ratingsPath, {...x, for (final m in _marks.keys) m: int.parse(x[m] as String)});
                  refresh();
                }, save: 'Save rating'),
                child: const Text('Rate this vendor'),
              ),
            ),
          if (ratings.hasError) Padding(padding: const EdgeInsets.only(top: 12), child: InlineBanner(message: why(ratings.error!), kind: BannerKind.error)),
          if (ratings.valueOrNull?.isNotEmpty == true) ...[
            heading('What the team said'),
            for (final r in ratings.value!)
              RowCard(
                title: '${r['by_name'] ?? 'Someone who left'}, ${_one([for (final m in _marks.keys) r[m] as int].reduce((a, b) => a + b) / 4)} of 5',
                detail: [r['note'], shortDate(r['created_at'])].whereType<String>().join('\n'),
                trailing: r['mine'] == true
                    ? IconButton(
                        tooltip: 'Remove your rating',
                        icon: const Icon(Icons.delete_outline),
                        onPressed: () async {
                          if (await confirm(context, 'Remove your rating?', yes: 'Remove') && context.mounted) {
                            await attempt(context, () async => ref.read(studioApiProvider).delete('$_path/ratings/${r['id']}'));
                            if (context.mounted) refresh();
                          }
                        })
                    : null,
              ),
          ],
        ]),
      ),
    );
  }
}
