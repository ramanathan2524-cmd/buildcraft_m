import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../attendance/attendance_screen.dart' show checkInLocationProvider;
import '../chat/chat_repository.dart' show apiReason;
import 'land_repository.dart';

/// Add a plot while standing on it. Outlines are drawn on the web.
class PlotFormScreen extends ConsumerStatefulWidget {
  const PlotFormScreen({super.key, this.at});

  /// Latitude and longitude picked on the map, if any.
  final (double, double)? at;
  @override
  ConsumerState<PlotFormScreen> createState() => _PlotFormScreenState();
}

class _PlotFormScreenState extends ConsumerState<PlotFormScreen> {
  final _form = GlobalKey<FormState>();
  final _text = {
    for (final k in ['district', 'taluk', 'village', 'street', 'surveyNo', 'subdivisionNo', 'pattaNo', 'ownerName', 'extent', 'notes'])
      k: TextEditingController(text: k == 'district' ? 'Chennai' : '')
  };
  String _unit = 'sqft', _ownerType = 'unknown', _landUse = 'residential';
  late (double, double)? _at = widget.at;
  bool _locating = false, _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _locate() async {
    setState(() {
      _locating = true;
      _error = null;
    });
    try {
      final at = await ref.read(checkInLocationProvider)();
      if (mounted) setState(() => _at = at);
    } catch (_) {
      if (mounted) setState(() => _error = 'Your location could not be read. Turn on location and allow it for this app.');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _save() async {
    if (_saving || !_form.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final saved = await ref.read(landRepositoryProvider).create({
        for (final e in _text.entries)
          if (e.key != 'extent' && e.value.text.trim().isNotEmpty) e.key: e.value.text.trim(),
        'extent': _number(_text['extent']!.text),
        'extentUnit': _unit,
        'ownerType': _ownerType,
        'landUse': _landUse,
        if (_at != null) ...{'lat': _at!.$1, 'lng': _at!.$2},
      });
      if (mounted) Navigator.pop(context, saved);
    } catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = apiReason(e) ?? friendlyError(e);
        });
      }
    }
  }

  double? _number(String s) => double.tryParse(s.replaceAll(',', '').trim());

  Widget _field(String key, String label, {bool required = false, int maxLength = 80, int lines = 1}) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: TextFormField(
          controller: _text[key],
          maxLength: maxLength,
          maxLines: lines,
          buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
          decoration: InputDecoration(labelText: label),
          validator: required ? (v) => (v ?? '').trim().isEmpty ? 'Enter the ${label.toLowerCase()}.' : null : null,
        ),
      );

  Widget _choice(String label, String value, Map<String, String> options, ValueChanged<String> onChanged) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: DropdownButtonFormField<String>(
          initialValue: value,
          isExpanded: true,
          decoration: InputDecoration(labelText: label),
          items: [for (final o in options.entries) DropdownMenuItem(value: o.key, child: Text(o.value))],
          onChanged: (v) => setState(() => onChanged(v!)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final seesOwner = ref.watch(landAccessProvider('land:owner'));
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Land map', title: Text('Add a plot')),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
            AppCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(_at == null
                    ? 'No location yet. Without one, the plot is in the list but not on the map.'
                    : 'Location: ${_at!.$1.toStringAsFixed(5)}, ${_at!.$2.toStringAsFixed(5)}'),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _locating ? null : _locate,
                  icon: const Icon(Icons.my_location),
                  label: Text(_locating ? 'Finding you…' : 'Use my location'),
                ),
              ]),
            ),
            const SizedBox(height: 18),
            _field('surveyNo', 'Survey number', required: true, maxLength: 40),
            _field('subdivisionNo', 'Sub-division', maxLength: 40),
            _field('pattaNo', 'Patta number', maxLength: 40),
            _field('village', 'Village', required: true, maxLength: 120),
            _field('taluk', 'Taluk'),
            _field('district', 'District', required: true),
            _field('street', 'Street', maxLength: 160),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                flex: 3,
                child: TextFormField(
                  controller: _text['extent'],
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Extent on the patta'),
                  validator: (v) => (_number(v ?? '') ?? 0) > 0 ? null : 'Enter the extent.',
                ),
              ),
              const SizedBox(width: 12),
              Expanded(flex: 2, child: _choice('Unit', _unit, unitNames, (v) => _unit = v)),
            ]),
            if (seesOwner) _field('ownerName', 'Owner name, as on the patta', maxLength: 200),
            _choice('Owner type', _ownerType, ownerTypes, (v) => _ownerType = v),
            _choice('Land use', _landUse, landUses, (v) => _landUse = v),
            _field('notes', 'Notes', maxLength: 2000, lines: 3),
            if (_error != null)
              Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: const TextStyle(color: BrandColors.danger))),
            FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : 'Save plot')),
          ]),
        ),
      ),
    );
  }
}
