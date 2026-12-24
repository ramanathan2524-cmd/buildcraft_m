import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../org/org_providers.dart';
import 'studio_common.dart';

const _path = '/quote-checks';
const _decisions = {'open': 'Not decided', 'accepted': 'Accepted', 'rejected': 'Rejected'};
double _amount(Json l) => asDouble(l['amount']) ?? ((l['quantity'] as num) * (l['rate'] as num) * 100).round() / 100;

class QuoteChecksScreen extends ConsumerWidget {
  const QuoteChecksScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: const WorkspaceBar(section: 'Management', title: Text('Quotation check')),
        floatingActionButton: canUse(ref, 'rfq:quote') && ref.watch(selectedProjectIdProvider) != null
            ? FloatingActionButton.extended(
                icon: const Icon(Icons.add),
                label: const Text('Check a quotation'),
                onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const QuoteEditScreen())))
            : null,
        body: SafeArea(
          child: Column(children: [
            const ProjectPicker(),
            Expanded(
              child: StudioBody(
                value: ref.watch(projectListProvider(_path)),
                onRefresh: () => ref.invalidate(projectListProvider(_path)),
                builder: (all) => [
                  if (all.isEmpty)
                    const EmptyState(icon: Icons.fact_check_outlined, title: 'No quotations checked yet', message: 'Finds wrong sums, repeated items and prices above what you usually pay.'),
                  for (final c in all)
                    RowCard(
                      title: c['title'] as String,
                      detail: '${c['vendor_name']}, ${money((c['result'] as Json)['total'] as num)}',
                      trailing: _pill(jsonList((c['result'] as Json)['findings']).length),
                      onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => _QuoteScreen(id: c['id'] as String))),
                    ),
                ],
              ),
            ),
          ]),
        ),
      );
}

Widget _pill(int n) => StatusPill(n == 0 ? 'Clean' : '$n to ask', color: n == 0 ? good : warn);

class _QuoteScreen extends ConsumerWidget {
  const _QuoteScreen({required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.watch(projectListProvider(_path)).valueOrNull?.where((x) => x['id'] == id).firstOrNull;
    if (c == null) return const Scaffold(appBar: WorkspaceBar(section: 'Quotation check', title: Text('Quotation')), body: LoadingState());
    final r = c['result'] as Json;
    final lines = jsonList(c['lines']), findings = jsonList(r['findings']);
    final saving = r['saving'] as num, tax = r['tax'] as num;
    Future<void> decide(String d) async {
      if (await attempt(context, () => ref.read(studioApiProvider).put('$_path/$id', {..._quoteInput(c), 'decision': d}, c['version']))) ref.invalidate(projectListProvider(_path));
    }

    return Scaffold(
      appBar: WorkspaceBar(section: 'Quotation check', title: Text(c['title'] as String, overflow: TextOverflow.ellipsis)),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          Row(children: [Expanded(child: Text(c['vendor_name'] as String, style: soft)), StatusPill(_decisions[c['decision']]!, color: Colors.blueGrey)]),
          heading(findings.isEmpty ? 'Nothing wrong found' : '${findings.length} thing${findings.length == 1 ? '' : 's'} to ask about'),
          if (saving > 0) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text('At your usual prices this would cost ${money(saving)} less before GST.')),
          for (final f in findings)
            RowCard(title: f['line'] == null ? 'Whole quotation' : 'Line ${(f['line'] as int) + 1}, ${lines[f['line'] as int]['description']}', detail: f['text'] as String),
          Text('${r['compared']} of ${lines.length} lines could be compared with your past orders and other quotations.', style: soft),
          heading('The quotation'),
          AppCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final l in lines) Fact('${l['description']}\n${plain(l['quantity'] as num)} ${l['unit']} at ${money(l['rate'] as num)}', money(_amount(l))),
              const Divider(),
              if (tax > 0) Fact('GST ${plain(c['tax_pct'] as num)}%', money(tax)),
              Fact('Total', money(r['total'] as num)),
            ]),
          ),
          if (c['note'] != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(c['note'] as String)),
          if (canUse(ref, 'rfq:quote')) ...[
            const SizedBox(height: 16),
            Row(children: [
              if (c['decision'] != 'accepted') Expanded(child: FilledButton(onPressed: () => decide('accepted'), child: const Text('Accept'))),
              if (c['decision'] == 'open') const SizedBox(width: 10),
              if (c['decision'] != 'rejected') Expanded(child: OutlinedButton(onPressed: () => decide('rejected'), child: const Text('Reject'))),
            ]),
            Row(children: [
              TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => QuoteEditScreen(was: c))), child: const Text('Edit')),
              TextButton(
                onPressed: () async {
                  if (await confirm(context, 'Delete the check of "${c['title']}"? This cannot be undone.') &&
                      context.mounted &&
                      await attempt(context, () => ref.read(studioApiProvider).delete('$_path/$id'))) {
                    ref.invalidate(projectListProvider(_path));
                    if (context.mounted) Navigator.pop(context);
                  }
                },
                child: const Text('Delete', style: TextStyle(color: bad)),
              ),
            ]),
          ],
        ]),
      ),
    );
  }
}

Json _quoteInput(Json c) => {
      'title': c['title'], 'vendorName': c['vendor_name'], 'lines': c['lines'], 'taxPct': c['tax_pct'], 'statedTotal': c['stated_total'], 'decision': c['decision'], 'note': c['note'],
    };

/// Type in a quotation line by line. Pasting from Excel is on the web.
class QuoteEditScreen extends ConsumerStatefulWidget {
  const QuoteEditScreen({super.key, this.was});
  final Json? was;
  @override
  ConsumerState<QuoteEditScreen> createState() => _QuoteEditScreenState();
}

class _QuoteEditScreenState extends ConsumerState<QuoteEditScreen> {
  late final List<Json> _lines = jsonList(widget.was?['lines']);
  late Json _head = widget.was == null ? {'taxPct': null, 'statedTotal': null, 'note': null} : _quoteInput(widget.was!);
  bool _busy = false;

  Future<void> _line([int? k]) => openForm(context, k == null ? 'Add a line' : 'Line ${k + 1}', [
        Field('description', 'Item', required: true, max: 300, initial: k == null ? null : _lines[k]['description'], hint: 'OPC cement 53 grade'),
        Field('unit', 'Unit', required: true, max: 30, initial: k == null ? null : _lines[k]['unit'], hint: 'bag'),
        Field('quantity', 'Quantity', kind: FieldKind.number, required: true, initial: k == null ? null : _lines[k]['quantity']),
        Field('rate', 'Rate for one (₹)', kind: FieldKind.number, required: true, initial: k == null ? null : _lines[k]['rate']),
        Field('amount', 'Amount written on it (₹), if any', kind: FieldKind.number, initial: k == null ? null : _lines[k]['amount']),
      ], (v) async => setState(() => k == null ? _lines.add(v) : _lines[k] = v), save: 'Keep line');

  Future<void> _details() => openForm(context, 'About the quotation', [
        Field('title', 'What is it for?', required: true, initial: _head['title'], hint: 'Cement and steel'),
        Field('vendorName', 'Who sent it?', required: true, initial: _head['vendorName']),
        Field('taxPct', 'GST %, if stated', kind: FieldKind.number, initial: _head['taxPct']),
        Field('statedTotal', 'Total written on it (₹)', kind: FieldKind.number, initial: _head['statedTotal']),
        Field('note', 'Note', max: 2000, initial: _head['note']),
      ], (v) async => setState(() => _head = {..._head, ...v}), save: 'Keep');

  Future<void> _save() async {
    setState(() => _busy = true);
    final body = {..._head, 'lines': _lines, 'decision': _head['decision'] ?? 'open'};
    final api = ref.read(studioApiProvider);
    final done = await attempt(context, () async {
      final was = widget.was;
      was == null ? await api.post(_path, {...body, 'projectId': ref.read(selectedProjectIdProvider)}) : await api.put('$_path/${was['id']}', body, was['version']);
    });
    if (!mounted) return;
    if (done) {
      ref.invalidate(projectListProvider(_path));
      Navigator.pop(context);
    } else {
      setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: const WorkspaceBar(section: 'Quotation check', title: Text('Check a quotation')),
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
            RowCard(
              title: _head['title'] as String? ?? 'What is it for, and who sent it?',
              detail: _head['title'] == null ? 'Tap to fill in' : '${_head['vendorName']}${_head['statedTotal'] == null ? '' : ', ${money(_head['statedTotal'] as num)}'}',
              trailing: const Icon(Icons.edit_outlined),
              onTap: _details,
            ),
            heading('Lines'),
            for (final (k, l) in _lines.indexed)
              RowCard(
                title: l['description'] as String,
                detail: '${plain(l['quantity'] as num)} ${l['unit']} at ${money(l['rate'] as num)} = ${money(_amount(l))}',
                trailing: IconButton(tooltip: 'Remove line ${k + 1}', icon: const Icon(Icons.close), onPressed: () => setState(() => _lines.removeAt(k))),
                onTap: () => _line(k),
              ),
            OutlinedButton.icon(icon: const Icon(Icons.add), label: const Text('Add a line'), onPressed: _line),
            const SizedBox(height: 16),
            FilledButton(onPressed: _busy || _lines.isEmpty || _head['title'] == null ? null : _save, child: const Text('Check it')),
            const Padding(padding: EdgeInsets.only(top: 12), child: Text('For a long quotation, use the web app. There you can paste the rows from Excel.', style: soft)),
          ]),
        ),
      );
}
