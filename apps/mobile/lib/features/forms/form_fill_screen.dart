import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'forms_repository.dart';

/// Renders a form template's fields by type and submits the answers.
class FormFillScreen extends ConsumerStatefulWidget {
  const FormFillScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<FormFillScreen> createState() => _FormFillScreenState();
}

class _FormFillScreenState extends ConsumerState<FormFillScreen> {
  final Map<String, dynamic> _data = {};
  bool _submitting = false;

  @override
  Widget build(BuildContext context) {
    final form = ref.watch(formDetailProvider(widget.id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('Fill form')),
      body: form.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(formDetailProvider(widget.id))),
        data: (f) {
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(f.title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              if (f.description != null && f.description!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(f.description!, style: const TextStyle(color: BrandColors.textMuted)),
              ],
              const SizedBox(height: 16),
              ...f.fields.map(_buildField),
              const SizedBox(height: 20),
              FilledButton.icon(
                onPressed: _submitting ? null : () => _submit(f),
                icon: const Icon(Icons.send),
                label: const Text('Submit'),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildField(FormFieldDef f) {
    final label = f.required ? '${f.label} *' : f.label;
    Widget child;
    switch (f.type) {
      case 'textarea':
        child = TextField(
          maxLines: 4,
          decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
          onChanged: (v) => _data[f.key] = v,
        );
        break;
      case 'number':
        child = TextField(
          keyboardType: TextInputType.number,
          decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
          onChanged: (v) => _data[f.key] = num.tryParse(v),
        );
        break;
      case 'boolean':
        child = _BoolField(label: label, onChanged: (v) => _data[f.key] = v);
        break;
      case 'date':
        child = _DateField(label: label, onChanged: (v) => _data[f.key] = v);
        break;
      case 'select':
        child = _SelectField(label: label, options: f.options, onChanged: (v) => _data[f.key] = v);
        break;
      case 'multiselect':
        child = _MultiSelectField(label: label, options: f.options, onChanged: (v) => _data[f.key] = v);
        break;
      default: // text
        child = TextField(
          decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
          onChanged: (v) => _data[f.key] = v,
        );
    }
    return Padding(padding: const EdgeInsets.only(bottom: 14), child: child);
  }

  Future<void> _submit(FormTemplate f) async {
    // Drop nulls / empty strings so the server validates only provided answers.
    final payload = <String, dynamic>{};
    _data.forEach((k, v) {
      if (v == null) return;
      if (v is String && v.isEmpty) return;
      if (v is List && v.isEmpty) return;
      payload[k] = v;
    });
    setState(() => _submitting = true);
    try {
      await ref.read(formsRepositoryProvider).submit(widget.id, payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Submitted')));
        Navigator.of(context).pop();
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }
}

class _BoolField extends StatefulWidget {
  const _BoolField({required this.label, required this.onChanged});
  final String label;
  final ValueChanged<bool> onChanged;
  @override
  State<_BoolField> createState() => _BoolFieldState();
}

class _BoolFieldState extends State<_BoolField> {
  bool _v = false;
  @override
  Widget build(BuildContext context) => SwitchListTile(
        value: _v,
        title: Text(widget.label),
        contentPadding: EdgeInsets.zero,
        onChanged: (v) {
          setState(() => _v = v);
          widget.onChanged(v);
        },
      );
}

class _DateField extends StatefulWidget {
  const _DateField({required this.label, required this.onChanged});
  final String label;
  final ValueChanged<String?> onChanged;
  @override
  State<_DateField> createState() => _DateFieldState();
}

class _DateFieldState extends State<_DateField> {
  DateTime? _v;
  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
        icon: const Icon(Icons.event),
        label: Text(_v == null ? widget.label : '${widget.label}: ${_v!.toIso8601String().substring(0, 10)}'),
        onPressed: () async {
          final d = await showDatePicker(
            context: context,
            initialDate: _v ?? DateTime.now(),
            firstDate: DateTime(2000),
            lastDate: DateTime(2100),
          );
          if (d != null) {
            setState(() => _v = d);
            widget.onChanged(d.toIso8601String().substring(0, 10));
          }
        },
      );
}

class _SelectField extends StatefulWidget {
  const _SelectField({required this.label, required this.options, required this.onChanged});
  final String label;
  final List<String> options;
  final ValueChanged<String?> onChanged;
  @override
  State<_SelectField> createState() => _SelectFieldState();
}

class _SelectFieldState extends State<_SelectField> {
  String? _v;
  @override
  Widget build(BuildContext context) => DropdownButtonFormField<String>(
        isExpanded: true,
        initialValue: _v,
        decoration: InputDecoration(labelText: widget.label, border: const OutlineInputBorder()),
        items: widget.options.map((o) => DropdownMenuItem(value: o, child: Text(o))).toList(),
        onChanged: (v) {
          setState(() => _v = v);
          widget.onChanged(v);
        },
      );
}

class _MultiSelectField extends StatefulWidget {
  const _MultiSelectField({required this.label, required this.options, required this.onChanged});
  final String label;
  final List<String> options;
  final ValueChanged<List<String>> onChanged;
  @override
  State<_MultiSelectField> createState() => _MultiSelectFieldState();
}

class _MultiSelectFieldState extends State<_MultiSelectField> {
  final Set<String> _sel = {};
  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.label, style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            children: widget.options
                .map((o) => FilterChip(
                      label: Text(o),
                      selected: _sel.contains(o),
                      onSelected: (on) {
                        setState(() => on ? _sel.add(o) : _sel.remove(o));
                        widget.onChanged(_sel.toList());
                      },
                    ))
                .toList(),
          ),
        ],
      );
}
