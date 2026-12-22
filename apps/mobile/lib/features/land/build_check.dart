import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../chat/chat_repository.dart' show apiReason;
import 'land_repository.dart';

/// "What can be built here?" using the 2019 combined building rules on the API.
class BuildCheck extends ConsumerStatefulWidget {
  const BuildCheck(this.plot, {super.key});
  final Plot plot;
  @override
  ConsumerState<BuildCheck> createState() => _BuildCheckState();
}

class _BuildCheckState extends ConsumerState<BuildCheck> {
  final _values = {
    'roadWidthM': TextEditingController(text: '9'),
    'buildingHeightM': TextEditingController(text: '9'),
    'dwellings': TextEditingController(text: '2'),
    'commercialSqm': TextEditingController(text: '0'),
    'plotWidthM': TextEditingController(),
    'plotDepthM': TextEditingController(),
  };
  static const _labels = {
    'roadWidthM': 'Road width (m)', 'buildingHeightM': 'Height (m)', 'dwellings': 'Homes', 'commercialSqm': 'Shops (sq m)',
    'plotWidthM': 'Plot width (m)', 'plotDepthM': 'Plot depth (m)',
  };
  Map<String, dynamic>? _result;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in _values.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _check() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
      _result = null;
    });
    try {
      final r = await ref.read(landRepositoryProvider)
          .feasibility(widget.plot.id, {for (final e in _values.entries) if (e.value.text.trim().isNotEmpty) e.key: e.value.text.trim()});
      if (mounted) setState(() => _result = r);
    } catch (e) {
      if (mounted) setState(() => _error = apiReason(e) ?? friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _input(String key) => Expanded(
        child: TextField(
          controller: _values[key],
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: _labels[key]),
          onChanged: (_) {
            if (_result != null) setState(() => _result = null);
          },
        ),
      );

  @override
  Widget build(BuildContext context) {
    final r = _result;
    return ExpansionTile(
      tilePadding: EdgeInsets.zero,
      childrenPadding: const EdgeInsets.only(top: 8, bottom: 12),
      expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
      title: const Text('What can be built here?', style: TextStyle(fontWeight: FontWeight.w700)),
      children: [
        Row(children: [_input('roadWidthM'), const SizedBox(width: 12), _input('buildingHeightM')]),
        const SizedBox(height: 12),
        Row(children: [_input('dwellings'), const SizedBox(width: 12), _input('commercialSqm')]),
        const SizedBox(height: 12),
        Row(children: [_input('plotWidthM'), const SizedBox(width: 12), _input('plotDepthM')]),
        const SizedBox(height: 12),
        FilledButton(onPressed: _busy ? null : _check, child: const Text('Check the rules')),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: const TextStyle(color: BrandColors.danger))),
        if (r != null) ...[
          const SizedBox(height: 14),
          Text(r['allowed'] == true ? 'Fits these rules' : 'Does not fit',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: r['allowed'] == true ? BrandColors.success : BrandColors.danger)),
          for (final issue in r['issues'] as List) Padding(padding: const EdgeInsets.only(top: 4), child: Text('$issue')),
          for (final (label, value) in buildLimits(r)) DetailRow(label, value),
          const SizedBox(height: 6),
          Text('${r['rule']}. ${r['notice']}', style: const TextStyle(fontSize: 13, color: BrandColors.textMuted)),
        ],
      ],
    );
  }
}

List<(String, String)> buildLimits(Map<String, dynamic> r) {
  final s = r['setbacks'] as Map;
  final sides = switch (s['sides']) { 0 => 'none at the sides', 2 => '${s['sideM']} m on both sides', _ => '${s['sideM']} m on one side' };
  final footprint = (r['footprintSqm'] as num?)?.toDouble() ?? 0;
  return [
    ('Most floor area', '${areaShort((r['maxFloorAreaSqm'] as num).toDouble())} at FSI ${r['fsi']}'),
    ('Height limit', '${r['maxHeightM']} m${r['maxFloors'] == null ? '' : ' (${r['maxFloors']})'}'),
    if (r['maxDwellings'] != null) ('Most homes', '${r['maxDwellings']}'),
    ('Open space', 'Front ${s['frontM']} m, rear ${s['rearM']} m, $sides${s['note'] == null ? '' : '. ${s['note']}'}'),
    if (footprint > 0) ('Ground floor', 'Up to ${areaShort(footprint)}'),
  ];
}
