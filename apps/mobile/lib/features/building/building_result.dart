import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../land/land_repository.dart' show rupees;
import 'building_repository.dart';

String _full(Object? v) => '₹${NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: 0).format(number(v))}';
String _count(Object? v) => NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: 0).format(number(v));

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
  const BuildingResultScreen({super.key, required this.result, this.name = '', this.onSave});
  final Json result;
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
            segments: const [
              ButtonSegment(value: 'cost', label: Text('Cost')),
              ButtonSegment(value: 'rules', label: Text('Rules')),
              ButtonSegment(value: 'materials', label: Text('Materials')),
            ],
            selected: {_tab},
            onSelectionChanged: (v) => setState(() => _tab = v.first),
          ),
          const SizedBox(height: 8),
          ...switch (_tab) { 'rules' => _rules(rules), 'materials' => _materials(cost), _ => _cost(cost) },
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
