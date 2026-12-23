import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../chat/chat_repository.dart' show apiReason;
import 'permits_repository.dart';

/// One approval: its status, papers, dates and fee.
class PermitScreen extends ConsumerStatefulWidget {
  const PermitScreen({super.key, required this.permit, required this.mayEdit});
  final Permit permit;
  final bool mayEdit;
  @override
  ConsumerState<PermitScreen> createState() => _PermitScreenState();
}

class _PermitScreenState extends ConsumerState<PermitScreen> {
  late final Permit _p = widget.permit;
  late String _status = _p.status;
  late final _papers = [..._p.documents];
  late final _dates = {'dueOn': _p.dueOn, 'appliedOn': _p.appliedOn, 'grantedOn': _p.grantedOn, 'expiresOn': _p.expiresOn};
  late final _reference = TextEditingController(text: _p.referenceNo);
  late final _fee = TextEditingController(text: _p.fee == null ? '' : '${_p.fee}'.replaceFirst(RegExp(r'\.0+$'), ''));
  late final _note = TextEditingController(text: _p.note);
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _reference.dispose();
    _fee.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final fee = double.tryParse(_fee.text.trim());
    if (_fee.text.trim().isNotEmpty && fee == null) {
      setState(() => _error = 'Enter the fee as a number.');
      return;
    }
    if (_status == 'granted' && _dates['grantedOn'] == null) {
      setState(() => _error = 'Enter the date it was granted.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    try {
      await ref.read(permitsRepositoryProvider).save(_p, {
        'status': _status,
        'documents': [for (final (name, done) in _papers) {'name': name, 'done': done}],
        'referenceNo': text(_reference), 'fee': fee, 'note': text(_note), ..._dates,
      });
      ref.invalidate(permitsProvider);
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = apiReason(e) ?? friendlyError(e);
        });
      }
    }
  }

  Widget _date(String key, String label) {
    final value = _dates[key];
    return InkWell(
      onTap: !widget.mayEdit
          ? null
          : () async {
              final d = await showDatePicker(
                  context: context, initialDate: value == null ? DateTime.now() : DateTime.parse(value), firstDate: DateTime(2000), lastDate: DateTime(2060));
              if (d != null && mounted) setState(() => _dates[key] = DateFormat('yyyy-MM-dd').format(d));
            },
      child: InputDecorator(
        isEmpty: value == null,
        decoration: InputDecoration(
          labelText: label,
          suffixIcon: value != null && widget.mayEdit
              ? IconButton(tooltip: 'Clear $label', icon: const Icon(Icons.close, size: 18), onPressed: () => setState(() => _dates[key] = null))
              : const Icon(Icons.calendar_today_outlined, size: 18),
        ),
        child: value == null ? null : Text(DateFormat('d MMM yy').format(DateTime.parse(value))),
      ),
    );
  }

  Widget _pair(Widget a, Widget b) =>
      Padding(padding: const EdgeInsets.only(bottom: 12), child: Row(children: [Expanded(child: a), const SizedBox(width: 12), Expanded(child: b)]));

  @override
  Widget build(BuildContext context) {
    final edit = widget.mayEdit;
    return Scaffold(
      appBar: WorkspaceBar(section: 'Permits', title: Text(_p.title, overflow: TextOverflow.ellipsis)),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          Text(_p.title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          if (_p.authority.isNotEmpty) Text(_p.authority, style: const TextStyle(color: BrandColors.textMuted)),
          if (_p.why.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_p.why)),
          const SizedBox(height: 16),
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final s in permitStatuses.entries)
              ChoiceChip(label: Text(s.value), selected: _status == s.key, onSelected: edit ? (_) => setState(() => _status = s.key) : null),
          ]),
          if (_papers.isNotEmpty) ...[
            const SizedBox(height: 16),
            AppCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Papers', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                for (final (k, (name, done)) in _papers.indexed)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    title: Text(name),
                    value: done,
                    onChanged: edit ? (v) => setState(() => _papers[k] = (name, v ?? false)) : null,
                  ),
              ]),
            ),
          ],
          const SizedBox(height: 20),
          _pair(_date('dueOn', 'Target date'), _date('appliedOn', 'Applied on')),
          _pair(_date('grantedOn', 'Granted on'), _date('expiresOn', 'Valid to')),
          _pair(
            TextField(controller: _reference, enabled: edit, maxLength: 100, decoration: const InputDecoration(labelText: 'Application no.', counterText: '')),
            TextField(
              controller: _fee,
              enabled: edit,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}'))],
              decoration: const InputDecoration(labelText: 'Fee paid (₹)'),
            ),
          ),
          TextField(controller: _note, enabled: edit, maxLines: 3, minLines: 1, maxLength: 2000, decoration: const InputDecoration(labelText: 'Note', counterText: '')),
          const SizedBox(height: 16),
          if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: InlineBanner(message: _error!, kind: BannerKind.error)),
          if (edit) FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
        ]),
      ),
    );
  }
}
