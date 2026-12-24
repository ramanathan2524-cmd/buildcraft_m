import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import '../land/land_repository.dart' show rupees;
import '../org/org_providers.dart';
import '../projects/projects_provider.dart';
import 'studio_common.dart';

const _path = '/investors';
double _sum(Iterable<Json> all, String k) => all.fold(0, (s, i) => s + asDouble(i[k])!);

List<Field> _investorFields([Json? v]) => [
      Field('name', 'Name', required: true, initial: v?['name']),
      Field('phone', 'Phone', max: 40, initial: v?['phone']),
      Field('email', 'Email', max: 200, initial: v?['email']),
      Field('note', 'Note', max: 2000, initial: v?['note']),
    ];

class InvestorsScreen extends ConsumerWidget {
  const InvestorsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    void refresh() => ref.invalidate(studioListProvider(_path));
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Management', title: Text('Investors')),
      floatingActionButton: canUse(ref, 'investor:manage')
          ? FloatingActionButton.extended(
              icon: const Icon(Icons.add),
              label: const Text('Add investor'),
              onPressed: () => openForm(context, 'Add investor', _investorFields(), (v) async {
                await ref.read(studioApiProvider).post(_path, v);
                refresh();
              }),
            )
          : null,
      body: SafeArea(
        child: StudioBody(
          value: ref.watch(studioListProvider(_path)),
          onRefresh: refresh,
          builder: (all) {
            if (all.isEmpty) return const [EmptyState(icon: Icons.savings_outlined, title: 'No investors yet', message: 'Only people with investor access can see this page.')];
            final money = [for (final i in all) ...jsonList(i['investments'])];
            return [
              NumberPanel([
                (rupees(_sum(money, 'committed')), 'Promised'),
                (rupees(_sum(money, 'paid_in')), 'Received'),
                (rupees(money.fold(0, (s, i) => s + (asDouble(i['committed'])! - asDouble(i['paid_in'])!).clamp(0, double.infinity))), 'Still to come in'),
                (rupees(_sum(money, 'paid_out')), 'Paid back'),
              ]),
              const SizedBox(height: 16),
              for (final i in all)
                RowCard(
                  title: i['name'] as String,
                  detail: jsonList(i['investments']).isEmpty ? 'Not in any project yet' : '${rupees(_sum(jsonList(i['investments']), 'paid_in'))} of ${rupees(_sum(jsonList(i['investments']), 'committed'))} received',
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => _InvestorScreen(id: i['id'] as String))),
                ),
            ];
          },
        ),
      ),
    );
  }
}

class _InvestorScreen extends ConsumerWidget {
  const _InvestorScreen({required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(studioListProvider(_path)).valueOrNull?.where((x) => x['id'] == id).firstOrNull;
    if (v == null) return const Scaffold(appBar: WorkspaceBar(section: 'Investors', title: Text('Investor')), body: LoadingState());
    final api = ref.read(studioApiProvider);
    final edit = canUse(ref, 'investor:manage');
    final investments = jsonList(v['investments']);
    final projects = ref.watch(projectsProvider).valueOrNull ?? const <Project>[];
    final free = {for (final p in projects) if (!investments.any((i) => i['project_id'] == p.id)) p.id: p.name};
    void refresh() => ref.invalidate(studioListProvider(_path));
    Future<void> remove(String question, String path) async {
      if (await confirm(context, question) && context.mounted && await attempt(context, () => api.delete(path))) refresh();
    }

    return Scaffold(
      appBar: WorkspaceBar(section: 'Investors', title: Text(v['name'] as String, overflow: TextOverflow.ellipsis)),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          Text([v['phone'], v['email'], v['note']].whereType<String>().join('\n').ifEmpty('No contact details'), style: soft),
          if (edit)
            Row(children: [
              TextButton(
                onPressed: () => openForm(context, 'Edit investor', _investorFields(v), (x) async {
                  await api.put('$_path/$id', x, v['version']);
                  refresh();
                }),
                child: const Text('Edit'),
              ),
              TextButton(
                onPressed: () async {
                  if (await confirm(context, 'Delete ${v['name']}? This cannot be undone.') && context.mounted && await attempt(context, () => api.delete('$_path/$id'))) {
                    refresh();
                    if (context.mounted) Navigator.pop(context);
                  }
                },
                child: const Text('Delete', style: TextStyle(color: bad)),
              ),
            ]),
          for (final i in investments) ...[
            heading(i['project_name'] as String),
            AppCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Fact('Promised', money(i['committed'] as num)),
                Fact('Received', money(i['paid_in'] as num)),
                if (i['paid_out'] != 0) Fact('Paid back', money(i['paid_out'] as num)),
                if (i['share_pct'] != null) Fact('Share of project', '${plain(i['share_pct'] as num)}%'),
                if (edit)
                  Wrap(spacing: 8, children: [
                    TextButton(
                      onPressed: () => openForm(context, 'Record a payment', [
                        const Field('kind', 'What happened', kind: FieldKind.choice, required: true, initial: 'paid_in', options: {'paid_in': 'Received from investor', 'paid_out': 'Paid back to investor'}),
                        const Field('amount', 'Amount (₹)', kind: FieldKind.number, required: true),
                        Field('onDate', 'Date', kind: FieldKind.day, required: true, initial: isoToday()),
                        const Field('note', 'Note', max: 300),
                      ], (x) async {
                        await api.post('$_path/investments/${i['id']}/entries', x);
                        refresh();
                      }, save: 'Save payment'),
                      child: const Text('Record a payment'),
                    ),
                    TextButton(
                      onPressed: () => openForm(context, 'Change amount or share', [
                        Field('committed', 'Amount promised (₹)', kind: FieldKind.number, required: true, initial: i['committed']),
                        Field('sharePct', 'Share of project %, if any', kind: FieldKind.number, initial: i['share_pct']),
                      ], (x) async {
                        await api.put('$_path/investments/${i['id']}', x, i['version']);
                        refresh();
                      }),
                      child: const Text('Change'),
                    ),
                    if (jsonList(i['entries']).isEmpty) TextButton(onPressed: () => remove('Remove this investor from ${i['project_name']}?', '$_path/investments/${i['id']}'), child: const Text('Remove')),
                  ]),
              ]),
            ),
            const SizedBox(height: 8),
            for (final e in jsonList(i['entries']))
              RowCard(
                title: '${e['kind'] == 'paid_in' ? 'Received' : 'Paid back'} ${money(e['amount'] as num)}',
                detail: [shortDate(e['on_date']), e['note']].whereType<String>().join(', '),
                trailing: edit
                    ? IconButton(
                        tooltip: 'Delete payment',
                        icon: const Icon(Icons.delete_outline),
                        onPressed: () => remove('Delete this payment of ${money(e['amount'] as num)}? This cannot be undone.', '$_path/entries/${e['id']}'))
                    : null,
              ),
          ],
          if (edit && free.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: OutlinedButton(
                onPressed: () => openForm(context, 'Add to a project', [
                  Field('projectId', 'Project', kind: FieldKind.choice, required: true, options: free),
                  const Field('committed', 'Amount promised (₹)', kind: FieldKind.number, required: true),
                  const Field('sharePct', 'Share of project %, if any', kind: FieldKind.number),
                ], (x) async {
                  await api.post('$_path/$id/investments', x);
                  refresh();
                }),
                child: const Text('Add to a project'),
              ),
            ),
        ]),
      ),
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}
