import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../attendance/attendance_screen.dart' show checkInLocationProvider;
import '../chat/chat_repository.dart' show apiReason;
import '../org/active_org.dart';

typedef Json = Map<String, dynamic>;
List<Json> jsonList(dynamic v) => [for (final x in (v as List? ?? const [])) (x as Map).cast<String, dynamic>()];
double? asDouble(dynamic v) => (v as num?)?.toDouble();
String money(num v) => '₹${NumberFormat.decimalPattern('en_IN').format(v)}';
String shortDate(dynamic iso) => DateFormat('d MMM y').format(DateTime.parse(iso as String).toLocal());
String isoToday() => DateFormat('yyyy-MM-dd').format(DateTime.now());
String plain(num v) => '$v'.replaceFirst(RegExp(r'\.0+$'), '');
String why(Object e) => apiReason(e) ?? friendlyError(e);
const good = Color(0xFF175C4F), warn = Color(0xFF7A4F00), bad = Color(0xFFA32D20);

class StudioApi {
  StudioApi(this._api);
  final ApiClient _api;
  Future<dynamic> get(String path, {Json? query}) async => (await _api.get<Json>(path, query: query)).data!['data'];
  Future<dynamic> post(String path, Json body) async => (await _api.post<Json>(path, body: body)).data!['data'];
  Future<dynamic> put(String path, Json body, dynamic version) async =>
      (await _api.put<Json>(path, body: body, headers: {'if-match': '$version'})).data!['data'];
  Future<dynamic> delete(String path) async => (await _api.delete<Json>(path)).data!['data'];
}

final studioApiProvider = Provider((ref) => StudioApi(ref.watch(apiClientProvider)));

/// A list for the whole company, by API path.
final studioListProvider = FutureProvider.autoDispose.family<List<Json>, String>((ref, path) async {
  if (ref.watch(activeOrgIdProvider) == null) return const [];
  return jsonList(await ref.read(studioApiProvider).get(path));
});

/// A list for the selected project, by API path.
final projectListProvider = FutureProvider.autoDispose.family<List<Json>, String>((ref, path) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (ref.watch(activeOrgIdProvider) == null || projectId == null) return const [];
  return jsonList(await ref.read(studioApiProvider).get(path, query: {'projectId': projectId}));
});

Future<bool> confirm(BuildContext context, String question, {String yes = 'Delete'}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(content: Text(question), actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        TextButton(onPressed: () => Navigator.pop(c, true), child: Text(yes)),
      ]),
    ) ??
    false;

/// Runs a change and shows the reason if it fails. True when it worked.
Future<bool> attempt(BuildContext context, Future<void> Function() work) async {
  final messenger = ScaffoldMessenger.of(context);
  try {
    await work();
    return true;
  } catch (e) {
    messenger.showSnackBar(SnackBar(content: Text(why(e))));
    return false;
  }
}

const soft = TextStyle(fontSize: 14, color: BrandColors.textMuted);
const strong = TextStyle(fontWeight: FontWeight.w700);
Widget heading(String t) => Padding(padding: const EdgeInsets.fromLTRB(2, 20, 2, 10), child: Text(t, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)));

/// The dark panel with the main numbers.
class NumberPanel extends StatelessWidget {
  const NumberPanel(this.items, {super.key, this.progress});
  final List<(String, String)> items;
  final double? progress;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(color: BrandColors.primary, borderRadius: BorderRadius.circular(20)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          LayoutBuilder(
            builder: (_, box) => Wrap(runSpacing: 14, children: [
              for (final (k, (value, label)) in items.indexed)
                SizedBox(
                  width: k == 0 && items.length.isOdd ? box.maxWidth : box.maxWidth / 2,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(value, style: const TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w800)),
                    Text(label, style: const TextStyle(color: Colors.white70, fontSize: 14)),
                  ]),
                ),
            ]),
          ),
          if (progress != null)
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(9),
                child: LinearProgressIndicator(value: progress, minHeight: 8, color: BrandColors.accent, backgroundColor: const Color(0x33FFFFFF)),
              ),
            ),
        ]),
      );
}

class Fact extends StatelessWidget {
  const Fact(this.label, this.value, {super.key});
  final String label, value;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(label, style: const TextStyle(color: BrandColors.textMuted))),
          const SizedBox(width: 12),
          Flexible(child: Text(value, textAlign: TextAlign.right, style: strong)),
        ]),
      );
}

enum FieldKind { text, number, choice, day, slider, place }

class Field {
  const Field(this.key, this.label, {this.kind = FieldKind.text, this.required = false, this.initial, this.options = const {}, this.hint, this.max = 160});
  final String key, label;
  final FieldKind kind;
  final bool required;
  final Object? initial;
  final Map<String, String> options;
  final String? hint;
  final int max;
}

/// One simple form for every small edit. [onSave] gets the values by key; empty ones are null.
class StudioForm extends ConsumerStatefulWidget {
  const StudioForm({super.key, required this.title, required this.fields, required this.onSave, this.save = 'Save'});
  final String title, save;
  final List<Field> fields;
  final Future<void> Function(Json values) onSave;
  @override
  ConsumerState<StudioForm> createState() => _StudioFormState();
}

Future<bool> openForm(BuildContext context, String title, List<Field> fields, Future<void> Function(Json) onSave, {String save = 'Save'}) async =>
    await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => StudioForm(title: title, fields: fields, onSave: onSave, save: save))) ?? false;

class _StudioFormState extends ConsumerState<StudioForm> {
  final _form = GlobalKey<FormState>();
  late final _text = {
    for (final f in widget.fields)
      if (f.kind == FieldKind.text || f.kind == FieldKind.number) f.key: TextEditingController(text: f.initial is num ? plain(f.initial! as num) : f.initial as String? ?? '')
  };
  late final Json _values = {
    for (final f in widget.fields)
      if (!_text.containsKey(f.key)) f.key: f.initial
  };
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  static double? _number(String s) => double.tryParse(s.replaceAll(RegExp(r'[,₹\s]'), ''));

  Future<void> _save() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.onSave({
        ..._values,
        for (final f in widget.fields)
          if (_text[f.key]?.text.trim() case final String t) f.key: t.isEmpty ? null : f.kind == FieldKind.number ? _number(t) : t,
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = why(e);
        });
      }
    }
  }

  Widget _field(Field f) {
    switch (f.kind) {
      case FieldKind.text || FieldKind.number:
        final number = f.kind == FieldKind.number;
        return TextFormField(
          controller: _text[f.key],
          maxLength: number ? 20 : f.max,
          minLines: 1,
          maxLines: f.max > 300 ? 4 : 1,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : null,
          inputFormatters: number ? [FilteringTextInputFormatter.allow(RegExp(r'[\d,.]'))] : null,
          decoration: InputDecoration(labelText: f.label, hintText: f.hint, counterText: ''),
          validator: (v) => (v ?? '').trim().isEmpty
              ? (f.required ? 'Fill this in' : null)
              : number && _number(v!) == null
                  ? 'Enter a number'
                  : null,
        );
      case FieldKind.choice:
        return DropdownButtonFormField<String>(
          initialValue: _values[f.key] as String?,
          isExpanded: true,
          decoration: InputDecoration(labelText: f.label),
          items: [for (final o in f.options.entries) DropdownMenuItem(value: o.key, child: Text(o.value, overflow: TextOverflow.ellipsis))],
          validator: (v) => f.required && v == null ? 'Choose one' : null,
          onChanged: (v) => _values[f.key] = v,
        );
      case FieldKind.day:
        final value = _values[f.key] as String?;
        return InkWell(
          onTap: () async {
            final d = await showDatePicker(context: context, initialDate: value == null ? DateTime.now() : DateTime.parse(value), firstDate: DateTime(2000), lastDate: DateTime(2060));
            if (d != null && mounted) setState(() => _values[f.key] = DateFormat('yyyy-MM-dd').format(d));
          },
          child: InputDecorator(
            isEmpty: value == null,
            decoration: InputDecoration(
              labelText: f.label,
              suffixIcon: value != null && !f.required
                  ? IconButton(tooltip: 'Clear ${f.label}', icon: const Icon(Icons.close, size: 18), onPressed: () => setState(() => _values[f.key] = null))
                  : const Icon(Icons.calendar_today_outlined, size: 18),
            ),
            child: value == null ? null : Text(shortDate(value)),
          ),
        );
      case FieldKind.slider:
        final value = (_values[f.key] as num? ?? 0).toDouble();
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${f.label}: ${value.round()}%', style: strong),
          Slider(value: value, max: 100, divisions: 100, label: '${value.round()}%', onChanged: (v) => setState(() => _values[f.key] = v.round())),
        ]);
      case FieldKind.place:
        final at = _values[f.key] as (double, double)?;
        return OutlinedButton.icon(
          icon: Icon(at == null ? Icons.my_location : Icons.check),
          label: Text(at == null ? 'Use my location for the map' : 'Location marked. Tap to mark again.'),
          onPressed: () async {
            try {
              final here = await ref.read(checkInLocationProvider)();
              if (mounted) setState(() => _values[f.key] = here);
            } catch (_) {
              if (mounted) setState(() => _error = 'Your location could not be read. Turn on location and allow it for this app.');
            }
          },
        );
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: WorkspaceBar(section: 'BuildCraft', title: Text(widget.title, overflow: TextOverflow.ellipsis)),
        body: SafeArea(
          child: Form(
            key: _form,
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (final f in widget.fields) Padding(padding: const EdgeInsets.only(bottom: 14), child: _field(f)),
                if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 14), child: InlineBanner(message: _error!, kind: BannerKind.error)),
                FilledButton(onPressed: _busy ? null : _save, child: Text(widget.save)),
              ]),
            ),
          ),
        ),
      );
}

/// Loading, error with retry, and pull to refresh, around a list of widgets.
class StudioBody extends StatelessWidget {
  const StudioBody({super.key, required this.value, required this.onRefresh, required this.builder});
  final AsyncValue<List<Json>> value;
  final VoidCallback onRefresh;
  final List<Widget> Function(List<Json>) builder;
  @override
  Widget build(BuildContext context) => value.when(
        skipLoadingOnReload: true,
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: why(e), onRetry: onRefresh),
        data: (all) => RefreshIndicator(
          onRefresh: () async => onRefresh(),
          child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 8, 16, 96), children: builder(all)),
        ),
      );
}

/// A tappable row: title, soft line, and something on the right.
class RowCard extends StatelessWidget {
  const RowCard({super.key, required this.title, this.detail, this.trailing, this.onTap});
  final String title;
  final String? detail;
  final Widget? trailing;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: AppCard(
          onTap: onTap,
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: strong), if (detail != null && detail!.isNotEmpty) Text(detail!, style: soft)]),
            ),
            if (trailing != null) ...[const SizedBox(width: 10), trailing!],
          ]),
        ),
      );
}
