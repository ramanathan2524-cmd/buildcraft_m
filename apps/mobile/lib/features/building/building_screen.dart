import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../chat/chat_repository.dart' show apiReason;
import '../common/project_picker.dart';
import '../land/land_repository.dart' show rupees;
import '../org/org_providers.dart';
import 'building_repository.dart';
import 'building_result.dart';

class _Floor {
  _Floor(this.name, this.use, String area) : area = TextEditingController(text: area);
  final String name;
  String use;
  final TextEditingController area;
}

const _floorNames = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor'];

/// Enter a finished design, then see its cost and the Tamil Nadu rule checks.
class BuildingScreen extends ConsumerStatefulWidget {
  const BuildingScreen({super.key});
  @override
  ConsumerState<BuildingScreen> createState() => _BuildingScreenState();
}

class _BuildingScreenState extends ConsumerState<BuildingScreen> {
  static const _lengths = {
    'plotWidthM': 'Plot width (ft)', 'plotDepthM': 'Plot depth (ft)', 'roadWidthM': 'Road width (ft)', 'heightM': 'Building height (ft)',
    'frontM': 'Front (ft)', 'rearM': 'Rear (ft)', 'leftM': 'Left (ft)', 'rightM': 'Right (ft)',
  };
  static const _counts = {'homes': 'Homes', 'lifts': 'Lifts', 'cars': 'Car spaces', 'twoWheelers': 'Two-wheelers'};
  static const _money = {'months': 'Build months', 'ownMoney': 'Own money (₹)', 'loanRatePct': 'Loan interest (%)', 'loanYears': 'Loan years'};
  static const _start = {
    'plotWidthM': '40', 'plotDepthM': '60', 'roadWidthM': '30', 'heightM': '23', 'frontM': '10', 'rearM': '5', 'leftM': '5', 'rightM': '5',
    'homes': '1', 'lifts': '0', 'cars': '3', 'twoWheelers': '0', 'plot': '2400', 'guideline': '',
    'months': '', 'ownMoney': '', 'loanRatePct': '', 'loanYears': '',
  };
  final _text = {for (final e in _start.entries) e.key: TextEditingController(text: e.value)};
  final _floors = [_Floor('Ground floor', 'homes', '1200'), _Floor('First floor', 'homes', '1200')];
  String _city = 'chennai', _area = 'other', _quality = 'standard';
  bool _wall = true, _sewer = true, _busy = false;
  SavedPlan? _plan;

  /// "2027-02", or null when the start is not decided.
  String? _startMonth;
  String? _error;

  @override
  void dispose() {
    for (final c in [..._text.values, ..._floors.map((f) => f.area)]) {
      c.dispose();
    }
    super.dispose();
  }

  double? _num(TextEditingController c) => double.tryParse(c.text.replaceAll(',', '').trim());
  static String _tidy(double v) => v.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');

  void _open(SavedPlan p) {
    final i = p.input;
    setState(() {
      _plan = p;
      _error = null;
      _city = i['city'] as String;
      _area = i['areaType'] as String;
      _quality = i['quality'] as String;
      _wall = i['compoundWall'] as bool;
      _sewer = i['hasSewer'] as bool;
      for (final k in _lengths.keys) {
        _text[k]!.text = i[k] == null ? '' : _tidy(number(i[k]) / ftInM);
      }
      for (final k in _counts.keys) {
        _text[k]!.text = '${i[k]}';
      }
      for (final k in _money.keys) {
        _text[k]!.text = i[k] == null ? '' : _tidy(number(i[k]));
      }
      _startMonth = i['startMonth'] as String?;
      _text['plot']!.text = _tidy(number(i['plotAreaSqm']) / sqftInSqm);
      _text['guideline']!.text = i['guidelinePerSqm'] == null ? '' : _tidy(number(i['guidelinePerSqm']) * sqftInSqm);
      _floors
        ..clear()
        ..addAll([for (final f in i['floors'] as List) _Floor(f['name'] as String, f['use'] as String, _tidy(number(f['areaSqm']) / sqftInSqm))]);
    });
  }

  /// The API input, or a message about what is missing.
  (Json?, String?) _input() {
    final plot = _num(_text['plot']!) ?? 0, road = _num(_text['roadWidthM']!) ?? 0, height = _num(_text['heightM']!) ?? 0;
    if (plot < 11) return (null, 'Enter the plot area.');
    if (road < 2) return (null, 'Enter the road width.');
    if (height < 7) return (null, 'Enter the building height.');
    final floors = [
      for (final f in _floors)
        if ((_num(f.area) ?? 0) >= 2) {'name': f.name, 'use': f.use, 'areaSqm': _num(f.area)! * sqftInSqm}
    ];
    final hasHomes = floors.any((f) => f['use'] == 'homes');
    if (!hasHomes && !floors.any((f) => f['use'] == 'shops')) return (null, 'Enter the area of at least one floor of homes or shops.');
    final homes = (_num(_text['homes']!) ?? 0).truncate();
    if (hasHomes && homes < 1) return (null, 'Enter the number of homes.');
    final guideline = _num(_text['guideline']!) ?? 0;
    return (
      {
        'city': _city, 'areaType': _area, 'quality': _quality, 'compoundWall': _wall, 'hasSewer': _sewer,
        'plotAreaSqm': plot * sqftInSqm, 'floors': floors,
        for (final k in _lengths.keys)
          if (_num(_text[k]!) case final double v when v > 0 || !k.startsWith('plot')) k: v * ftInM,
        for (final k in _counts.keys) k: (_num(_text[k]!) ?? 0).truncate(),
        if (!hasHomes) 'homes': 0,
        for (final k in _money.keys)
          if (_num(_text[k]!) case final double v when v > 0 || k == 'ownMoney' || k == 'loanRatePct') k: k == 'months' || k == 'loanYears' ? v.truncate() : v,
        if (_startMonth != null) 'startMonth': _startMonth,
        if (guideline > 0) 'guidelinePerSqm': guideline / sqftInSqm,
      },
      null
    );
  }

  Future<void> _work(bool maySave) async {
    FocusScope.of(context).unfocus();
    final (input, missing) = _input();
    if (input == null) {
      setState(() => _error = missing);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final repository = ref.read(buildingRepositoryProvider);
    final projectId = ref.read(selectedProjectIdProvider);
    try {
      final result = await repository.calculate(input);
      if (!mounted) return;
      await Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => BuildingResultScreen(
            result: result,
            startMonth: _startMonth,
            name: _plan?.name ?? '',
            onSave: projectId == null || !maySave
                ? null
                : (name) async {
                    try {
                      _plan = await repository.save(projectId, name, input, plan: _plan);
                      ref.invalidate(savedPlansProvider);
                    } catch (e) {
                      throw apiReason(e) ?? friendlyError(e);
                    }
                  },
          ),
        ),
      );
    } catch (e) {
      if (mounted) setState(() => _error = apiReason(e) ?? friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickStart() async {
    final d = await showDatePicker(
        context: context, initialDate: _startMonth == null ? DateTime.now() : DateTime.parse('$_startMonth-01'), firstDate: DateTime(2000), lastDate: DateTime(2099, 12, 31), helpText: 'Any day in the start month');
    if (d != null && mounted) setState(() => _startMonth = '${d.year}-${d.month.toString().padLeft(2, '0')}');
  }

  Widget _field(String key, String label) => TextField(
        controller: _text[key],
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: InputDecoration(labelText: label),
      );
  Widget _pair(Widget a, Widget b) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 12), Expanded(child: b)]),
      );
  Widget _length(String key) => _field(key, _lengths[key]!);
  Widget _count(String key) => _field(key, _counts[key]!);
  Widget _choice(String label, String value, Map<String, String> options, ValueChanged<String> onChanged) => DropdownButtonFormField<String>(
        // A new key makes the field show a value that was set by opening a plan.
        key: ValueKey('$label$value'),
        initialValue: options.containsKey(value) ? value : null,
        isExpanded: true,
        decoration: InputDecoration(labelText: label),
        items: [for (final o in options.entries) DropdownMenuItem(value: o.key, child: Text(o.value, overflow: TextOverflow.ellipsis))],
        onChanged: (v) => setState(() => onChanged(v!)),
      );
  Widget _card(String title, List<Widget> children) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: AppCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
            const SizedBox(height: 14),
            ...children,
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    ref.listen(selectedProjectIdProvider, (_, __) => setState(() => _plan = null));
    final maySave = canUse(ref, 'estimate:create');
    final cities = ref.watch(citiesProvider);
    final plans = ref.watch(savedPlansProvider).valueOrNull ?? const <SavedPlan>[];
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Design & delivery', title: Text('Cost and rules')),
      body: SafeArea(
        child: cities.when(
          loading: () => const LoadingState(),
          error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(citiesProvider)),
          data: (all) => Column(children: [
            const ProjectPicker(),
            Expanded(
              child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
                if (plans.isNotEmpty)
                  _card('Saved plans', [
                    for (final p in plans)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text('${rupees(p.total)}. ${verdicts[p.verdict]}${p.drawingChanged ? '. The drawing changed' : ''}'),
                        trailing: Icon(p.id == _plan?.id ? Icons.check_circle : Icons.chevron_right, color: BrandColors.secondary),
                        onTap: () => _open(p),
                      ),
                    if (_plan != null)
                      Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _plan = null), icon: const Icon(Icons.add), label: const Text('Start a new plan from these sizes'))),
                  ]),
                _card('Place and plot', [
                  _choice('City or local body', _city, {for (final c in all) c.key: c.name}, (v) => _city = v),
                  const SizedBox(height: 12),
                  _pair(_field('plot', 'Plot area (sq ft)'), _length('roadWidthM')),
                  _pair(_length('plotWidthM'), _length('plotDepthM')),
                  _choice('Area type', _area, const {'other': 'Normal area', 'continuous': 'Continuous building area', 'ews': 'Economically weaker section area'}, (v) => _area = v),
                  const SizedBox(height: 12),
                  _field('guideline', 'Guideline value (₹ per sq ft), optional'),
                ]),
                _card('Building', [
                  for (final (k, f) in _floors.indexed) ...[
                    Row(children: [
                      Expanded(child: Text(f.name, style: const TextStyle(fontWeight: FontWeight.w700))),
                      if (_floors.length > 1)
                        IconButton(tooltip: 'Remove ${f.name}', icon: const Icon(Icons.close), onPressed: () => setState(() => _floors.removeAt(k).area.dispose())),
                    ]),
                    const SizedBox(height: 6),
                    _pair(
                      KeyedSubtree(key: ObjectKey(f), child: _choice('Use', f.use, floorUses, (v) => f.use = v)),
                      TextField(controller: f.area, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Area (sq ft)')),
                    ),
                  ],
                  OutlinedButton.icon(
                    onPressed: () => setState(() {
                      final above = _floors.where((f) => f.use != 'basement').length;
                      _floors.add(_Floor(above < _floorNames.length ? _floorNames[above] : 'Floor $above', _floors.last.use == 'shops' ? 'shops' : 'homes', _floors.last.area.text));
                    }),
                    icon: const Icon(Icons.add),
                    label: const Text('Add a floor'),
                  ),
                  const SizedBox(height: 14),
                  _pair(_count('homes'), _length('heightM')),
                  _pair(_count('cars'), _count('twoWheelers')),
                ]),
                _card('Open space around the building', [_pair(_length('frontM'), _length('rearM')), _pair(_length('leftM'), _length('rightM'))]),
                _card('Finish and extras', [
                  _pair(_choice('Finish', _quality, const {'basic': 'Basic', 'standard': 'Standard', 'premium': 'Premium'}, (v) => _quality = v), _count('lifts')),
                  SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Compound wall'), value: _wall, onChanged: (v) => setState(() => _wall = v)),
                  SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Public sewer on the road'), value: _sewer, onChanged: (v) => setState(() => _sewer = v)),
                ]),
                _card('Time and money', [
                  InkWell(
                    onTap: _pickStart,
                    child: InputDecorator(
                      isEmpty: _startMonth == null,
                      decoration: InputDecoration(
                        labelText: 'Start month',
                        suffixIcon: _startMonth == null
                            ? const Icon(Icons.calendar_today_outlined, size: 18)
                            : IconButton(tooltip: 'Clear start month', icon: const Icon(Icons.close, size: 18), onPressed: () => setState(() => _startMonth = null)),
                      ),
                      child: _startMonth == null ? null : Text(monthName(_startMonth, 1)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  _pair(_field('months', _money['months']!), _field('ownMoney', _money['ownMoney']!)),
                  _pair(_field('loanRatePct', _money['loanRatePct']!), _field('loanYears', _money['loanYears']!)),
                  const Text('Leave these empty if you are not sure. The cost above your own money is taken as the loan.', style: TextStyle(fontSize: 13, color: BrandColors.textMuted)),
                ]),
                if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: InlineBanner(message: _error!, kind: BannerKind.error)),
                FilledButton(onPressed: _busy ? null : () => _work(maySave), child: Text(_busy ? 'Working it out…' : 'Work out cost and rules')),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}
