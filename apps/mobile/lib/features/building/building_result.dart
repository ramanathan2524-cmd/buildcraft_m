import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../land/land_repository.dart' show rupees;
import 'building_repository.dart';

String _full(Object? v) => '₹${NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: 0).format(number(v))}';
String _count(Object? v) => NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: 0).format(number(v));

/// "Feb 2027" from the start month, or "Month 1" when none is set.
String monthName(String? start, int month) {
  if (start == null) return 'Month $month';
  final d = DateTime.parse('$start-01');
  return DateFormat('MMM y').format(DateTime(d.year, d.month + month - 1));
}

const _own = Color(0xFF0A8A72), _loan = Color(0xFFC9741A);

const verdicts = {'ok': 'Fits the rules', 'confirm': 'Fits, with points to confirm', 'fix': 'Breaks a rule'};
const _confirmColor = Color(0xFF8A5A00);
const _status = {
  'fix': ('Change the design', Icons.priority_high, BrandColors.danger),
  'confirm': ('Confirm with the authority', Icons.question_mark, _confirmColor),
  'include': ('Include in the design', Icons.add, BrandColors.info),
  'ok': ('Meets the rules', Icons.check, BrandColors.success),
};

/// Cost, rule checks and material quantities for one design.
class BuildingResultScreen extends StatefulWidget {
  const BuildingResultScreen({super.key, required this.result, this.startMonth, this.name = '', this.onSave});
  final Json result;
  final String? startMonth;
  final String name;

  /// Saves the plan under this name. Null when the person cannot save.
  final Future<void> Function(String name)? onSave;
  @override
  State<BuildingResultScreen> createState() => _BuildingResultScreenState();
}

class _BuildingResultScreenState extends State<BuildingResultScreen> {
  String _tab = 'cost';
  late final _name = TextEditingController(text: widget.name);
  bool _saving = false;
  (String, BannerKind)? _message;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_name.text.trim().length < 2) {
      setState(() => _message = ('Enter a name for this plan.', BannerKind.error));
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => _saving = true);
    (String, BannerKind) message = ('Plan saved.', BannerKind.success);
    try {
      await widget.onSave!(_name.text.trim());
    } catch (e) {
      message = ('$e', BannerKind.error);
    }
    if (mounted) {
      setState(() {
        _saving = false;
        _message = message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final cost = widget.result['cost'] as Json, rules = widget.result['rules'] as Json;
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Cost and rules', title: Text('Result')),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          _hero(cost, rules),
          const SizedBox(height: 16),
          SegmentedButton<String>(
            showSelectedIcon: false,
            style: const ButtonStyle(padding: WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 4))),
            segments: const [
              ButtonSegment(value: 'cost', label: Text('Cost')),
              ButtonSegment(value: 'rules', label: Text('Rules')),
              ButtonSegment(value: 'time', label: Text('Time')),
              ButtonSegment(value: 'materials', label: Text('Materials')),
            ],
            selected: {_tab},
            onSelectionChanged: (v) => setState(() => _tab = v.first),
          ),
          const SizedBox(height: 8),
          ...switch (_tab) { 'rules' => _rules(rules), 'time' => _time(widget.result['timeline'] as Json), 'materials' => _materials(cost), _ => _cost(cost) },
          if (widget.onSave != null) ...[
            const SizedBox(height: 24),
            TextField(controller: _name, maxLength: 160, decoration: const InputDecoration(labelText: 'Plan name', counterText: '')),
            const SizedBox(height: 12),
            SizedBox(width: double.infinity, child: FilledButton(onPressed: _saving ? null : _save, child: const Text('Save plan'))),
            if (_message != null) Padding(padding: const EdgeInsets.only(top: 12), child: InlineBanner(message: _message!.$1, kind: _message!.$2)),
          ],
        ]),
      ),
    );
  }

  Widget _hero(Json cost, Json rules) {
    const soft = TextStyle(color: Color(0xD9FFFFFF));
    final fixes = (rules['checks'] as List).where((c) => c['status'] == 'fix').length;
    final verdict = rules['verdict'] as String;
    Widget fact(String label, String value) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: soft.copyWith(fontSize: 13)),
          Text(value, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
        ]);
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(color: BrandColors.primary, borderRadius: BorderRadius.circular(20)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Likely cost to build', style: soft),
        Text(rupees(number(cost['total'])), style: const TextStyle(color: Colors.white, fontSize: 36, height: 1.25, fontWeight: FontWeight.w800)),
        Text('Between ${rupees(number(cost['lowTotal']))} and ${rupees(number(cost['highTotal']))}', style: soft),
        const SizedBox(height: 16),
        Wrap(spacing: 24, runSpacing: 10, children: [
          fact('Per sq ft', _full(cost['perSqft'])),
          fact('Built-up area', '${_count(cost['builtUpSqft'])} sq ft'),
          fact('FSI used', '${rules['fsi']['used']} of ${rules['fsi']['normal']}'),
        ]),
        const SizedBox(height: 16),
        Material(
          color: Colors.white,
          borderRadius: BorderRadius.circular(99),
          child: InkWell(
            borderRadius: BorderRadius.circular(99),
            onTap: () => setState(() => _tab = 'rules'),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 8, 16, 8),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                _mark(verdict),
                const SizedBox(width: 8),
                Flexible(child: Text(fixes > 0 ? '$fixes ${fixes == 1 ? 'rule is' : 'rules are'} not met' : verdicts[verdict]!, style: const TextStyle(fontWeight: FontWeight.w700))),
              ]),
            ),
          ),
        ),
      ]),
    );
  }

  Widget _mark(String status) => CircleAvatar(radius: 12, backgroundColor: _status[status]!.$3, child: Icon(_status[status]!.$2, size: 15, color: Colors.white));
  Widget _heading(String text, [String? value]) => Padding(
        padding: const EdgeInsets.only(top: 18, bottom: 6),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
          if (value != null) Text(value, style: const TextStyle(fontWeight: FontWeight.w800)),
        ]),
      );
  Widget _bullet(Object? text) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('•  '), Expanded(child: Text('$text'))]),
      );
  Widget _note(String text) => Padding(padding: const EdgeInsets.only(top: 12), child: Text(text, style: const TextStyle(fontSize: 13, color: BrandColors.textMuted)));

  List<Widget> _cost(Json cost) {
    final lines = (cost['lines'] as List).cast<Json>();
    final most = lines.fold<double>(1, (m, l) => number(l['amount']) > m ? number(l['amount']) : m);
    return [
      for (final (group, title, total) in [
        ('building', 'Building work', cost['buildingTotal']),
        ('extras', 'Extras', cost['extrasTotal']),
        ('charges', 'Fees and allowances', cost['chargesTotal'])
      ])
        if (number(total) > 0) ...[
          _heading(title, _full(total)),
          for (final l in lines.where((l) => l['group'] == group))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [Expanded(child: Text('${l['label']}')), const SizedBox(width: 12), Text(_full(l['amount']))]),
                const SizedBox(height: 5),
                FractionallySizedBox(
                  widthFactor: (number(l['amount']) / most).clamp(.01, 1),
                  child: Container(height: 8, decoration: const BoxDecoration(color: BrandColors.secondary, borderRadius: BorderRadius.horizontal(right: Radius.circular(4)))),
                ),
              ]),
            ),
        ],
      if (widget.result['finishes'] case final Map<String, dynamic> finishes) ...[
        _heading('The same design with each finish'),
        for (final (k, label) in [('basic', 'Basic'), ('standard', 'Standard'), ('premium', 'Premium')])
          Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(children: [Expanded(child: Text(label)), Text(rupees(number(finishes[k])))])),
      ],
      _heading('Not in this total'),
      for (final x in cost['notIncluded'] as List) _bullet(x),
      _note('This is an early budget, not a quotation. Your firm can set its own rates on the web app.'),
    ];
  }

  List<Widget> _rules(Json rules) {
    final checks = (rules['checks'] as List).cast<Json>();
    return [
      for (final s in _status.entries)
        if (checks.any((c) => c['status'] == s.key)) ...[
          _heading(s.value.$1),
          for (final c in checks.where((c) => c['status'] == s.key))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                _mark(s.key),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${c['title']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text('${c['detail']}'),
                    Text('${c['rule']}', style: const TextStyle(fontSize: 13, color: BrandColors.textMuted)),
                  ]),
                ),
              ]),
            ),
        ],
      _heading('Check at the site'),
      for (final x in rules['siteChecks'] as List) _bullet(x),
      _note('Approval: ${rules['authority']}. ${rules['notice']}'),
    ];
  }

  List<Widget> _time(Json t) {
    final months = t['months'] as int, peak = t['peak'] as Json, loan = t['loan'] as Json?;
    final payments = (t['payments'] as List).cast<Json>();
    final work = [...(t['work'] as List).cast<Json>()]..sort((a, b) => number(a['from']).compareTo(number(b['from'])));
    final top = number(peak['amount']) > 0 ? number(peak['amount']) : 1.0;
    String name(int m) => monthName(widget.startMonth, m);
    Widget row(String a, String b, [Color? dot]) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(children: [
            if (dot != null) Container(width: 10, height: 10, margin: const EdgeInsets.only(right: 8), decoration: BoxDecoration(color: dot, borderRadius: BorderRadius.circular(3))),
            Expanded(child: Text(a)),
            Text(b, style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
        );
    return [
      const SizedBox(height: 8),
      row('Build time', '$months month${months == 1 ? '' : 's'}'),
      row('Most needed in one month (${name(peak['month'] as int)})', rupees(top)),
      if (loan != null) ...[
        row('Loan needed', rupees(number(loan['amount']))),
        row('EMI for ${loan['years']} years at ${loan['ratePct']}%', _full(loan['emi'])),
        row('Interest while building', rupees(number(loan['interestWhileBuilding']))),
      ],
      _heading('Money needed each month'),
      if (loan != null)
        const Wrap(spacing: 16, children: [_Key(_own, 'Own money'), _Key(_loan, 'Loan')]),
      for (final p in payments)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(children: [
            SizedBox(width: 74, child: Text(name(p['month'] as int), style: const TextStyle(fontSize: 13))),
            Expanded(
              child: LayoutBuilder(builder: (_, box) {
                final fromLoan = loan == null ? 0.0 : number(p['loan']), own = number(p['amount']) - fromLoan;
                Widget bar(double v, Color c) => Container(
                    width: box.maxWidth * (v / top).clamp(0, 1), height: 12, decoration: BoxDecoration(color: c, border: const Border(right: BorderSide(color: BrandColors.bgLight, width: 1.5))));
                return Row(children: [if (own > 1) Flexible(child: bar(own, _own)), if (fromLoan > 1) Flexible(child: bar(fromLoan, _loan))]);
              }),
            ),
            SizedBox(width: 84, child: Text(rupees(number(p['amount'])), textAlign: TextAlign.end, style: const TextStyle(fontSize: 13))),
          ]),
        ),
      _heading('Order of work'),
      for (final w in work)
        row('${w['label']}', () {
          final first = name(number(w['from']).floor() + 1), last = name((number(w['to']) - 1e-9).ceil().clamp(1, months));
          return first == last ? first : widget.startMonth == null ? '$first to ${last.split(' ').last}' : '$first to $last';
        }()),
      _note('A usual order of work, for planning money. Rain, approvals and labour change it. Your bank decides the loan amount and when it is paid out.'),
    ];
  }

  List<Widget> _materials(Json cost) => [
        const SizedBox(height: 8),
        for (final m in cost['materials'] as List)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 9),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${m['label']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  Text('${_count(m['quantity'])}${switch (m['unit']) { 'brick' => '', 'bag' => ' bags', final u => ' $u' }} at ${_full(m['rate'])}', style: const TextStyle(color: BrandColors.textMuted)),
                ]),
              ),
              Text(_full(m['amount']), style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
          ),
        _note('For planning purchases. These amounts are already inside the building work, so do not add them again. Use the structural drawings before you order.'),
      ];
}

class _Key extends StatelessWidget {
  const _Key(this.color, this.label);
  final Color color;
  final String label;
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 10, height: 10, margin: const EdgeInsets.only(right: 6), decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
        Text(label, style: const TextStyle(fontSize: 13)),
      ]);
}
