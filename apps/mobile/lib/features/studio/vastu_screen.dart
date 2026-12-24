import 'dart:async';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../org/org_providers.dart';
import 'studio_common.dart';

const _path = '/vastu/reviews';
const vastuDirections = {'N': 'North', 'NE': 'North-east', 'E': 'East', 'SE': 'South-east', 'S': 'South', 'SW': 'South-west', 'W': 'West', 'NW': 'North-west'};
const _verdicts = {'good': ('Good', good), 'ok': ('Acceptable', warn), 'avoid': ('Usually avoided', bad)};
const _decisions = {'open': 'Not decided', 'keep': 'Keep the design', 'change': 'Change the design'};
final vastuPictureProvider = Provider<Future<Uint8List?> Function(ImageSource)>(
    (_) => (source) async => (await ImagePicker().pickImage(source: source, maxWidth: 2000, imageQuality: 85))?.readAsBytes());

/// The compass label of each cell of the 3 by 3 grid, in reading order.
List<String> vastuCells(String? top) {
  final ring = vastuDirections.keys.toList();
  return [
    for (final step in const [7, 0, 1, 6, null, 2, 5, 4, 3])
      step == null ? 'C' : top == null ? '' : ring[(ring.indexOf(top) + step) % 8]
  ];
}

class VastuScreen extends ConsumerWidget {
  const VastuScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    void open([Json? was]) => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => VastuReviewScreen(was: was)));
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Design & delivery', title: Text('Vastu review')),
      floatingActionButton: canUse(ref, 'drawing:create') && ref.watch(selectedProjectIdProvider) != null
          ? FloatingActionButton.extended(icon: const Icon(Icons.add), label: const Text('New review'), onPressed: open)
          : null,
      body: SafeArea(
        child: Column(children: [
          const ProjectPicker(),
          Expanded(
            child: StudioBody(
              value: ref.watch(projectListProvider(_path)),
              onRefresh: () => ref.invalidate(projectListProvider(_path)),
              builder: (all) => [
                if (all.isEmpty) const EmptyState(icon: Icons.explore_outlined, title: 'No reviews yet', message: 'Mark the rooms of a floor plan and see which suit their direction.'),
                for (final r in all)
                  RowCard(title: r['name'] as String, detail: _summary(r['findings'] == null ? null : jsonList(r['findings'])), trailing: const Icon(Icons.chevron_right), onTap: () => open(r)),
                const Padding(
                  padding: EdgeInsets.only(top: 8),
                  child: Text('Vastu is a traditional preference, and guides differ. It never replaces the structural, fire and building rules.', style: soft),
                ),
              ],
            ),
          ),
        ]),
      ),
    );
  }
}

String _summary(List<Json>? findings) {
  if (findings == null) return 'Direction not set yet';
  int n(String v) => findings.where((f) => f['verdict'] == v).length;
  return [if (n('good') > 0) '${n('good')} good', if (n('ok') > 0) '${n('ok')} acceptable', if (n('avoid') > 0) '${n('avoid')} to think about'].join(', ');
}

class VastuReviewScreen extends ConsumerStatefulWidget {
  const VastuReviewScreen({super.key, this.was});
  final Json? was;
  @override
  ConsumerState<VastuReviewScreen> createState() => _VastuReviewScreenState();
}

class _VastuReviewScreenState extends ConsumerState<VastuReviewScreen> {
  late final _name = TextEditingController(text: widget.was?['name'] as String? ?? 'Ground floor');
  late String? _top = widget.was?['top_direction'] as String?;
  late Json _frame = (widget.was?['frame'] as Json?) ?? {'x': 0, 'y': 0, 'w': 1, 'h': 1};
  late List<Json> _rooms = jsonList(widget.was?['rooms']);
  late List<Json> _questions = jsonList(widget.was?['questions']);
  late List<Json>? _findings = widget.was?['findings'] == null ? null : jsonList(widget.was!['findings']);
  Uint8List? _picture;
  double _shape = 4 / 3;
  Offset? _corner;
  bool _outline = false, _busy = false, _dirty = false;
  Timer? _wait;
  int _asked = 0;

  @override
  void dispose() {
    _wait?.cancel();
    _name.dispose();
    super.dispose();
  }

  void _change(VoidCallback f) {
    setState(() {
      f();
      _dirty = true;
      _findings = null;
    });
    _wait?.cancel();
    final asked = ++_asked;
    if (_top == null || _rooms.isEmpty) return;
    _wait = Timer(const Duration(milliseconds: 200), () async {
      try {
        final r = await ref.read(studioApiProvider).post('/vastu/check', {'topDirection': _top, 'frame': _frame, 'rooms': _rooms});
        if (mounted && asked == _asked) setState(() => _findings = jsonList(r));
      } catch (e) {
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(why(e))));
      }
    });
  }

  Future<void> _pick() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.photo_camera_outlined), title: const Text('Take a photo of the plan'), onTap: () => Navigator.pop(c, ImageSource.camera)),
          ListTile(leading: const Icon(Icons.photo_library_outlined), title: const Text('Choose a picture'), onTap: () => Navigator.pop(c, ImageSource.gallery)),
        ]),
      ),
    );
    if (source == null || !mounted) return;
    await attempt(context, () async {
      final bytes = await ref.read(vastuPictureProvider)(source);
      if (bytes == null) return;
      final image = await decodeImageFromList(bytes);
      if (mounted) {
        setState(() {
          _picture = bytes;
          _shape = image.width / image.height;
        });
      }
      image.dispose();
    });
  }

  Future<String?> _chooseRoom() {
    final guide = ref.read(studioListProvider('/vastu/guide')).valueOrNull ?? const <Json>[];
    return showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (c) => ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * .7),
        child: ListView(shrinkWrap: true, children: [
          const ListTile(title: Text('What is here?', style: strong)),
          for (final g in guide) ListTile(title: Text(g['label'] as String), onTap: () => Navigator.pop(c, g['key'] as String)),
        ]),
      ),
    );
  }

  Future<void> _tap(Offset p) async {
    if (_outline) {
      final a = _corner;
      if (a == null) {
        setState(() => _corner = p);
        return;
      }
      final box = Rect.fromPoints(a, p);
      setState(() => _corner = null);
      if (box.width < .05 || box.height < .05) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('That outline is too small. Tap two opposite corners.')));
        return;
      }
      _change(() {
        _frame = {'x': box.left, 'y': box.top, 'w': box.width, 'h': box.height};
        _outline = false;
      });
      return;
    }
    if (_rooms.length >= 80) return;
    final kind = await _chooseRoom();
    if (kind != null && mounted) _change(() => _rooms = [..._rooms, {'kind': kind, 'x': p.dx, 'y': p.dy}]);
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final was = widget.was;
    final body = {'name': _name.text.trim(), 'drawingId': was?['drawing_id'], 'topDirection': _top, 'frame': _frame, 'rooms': _rooms, 'questions': _questions};
    final api = ref.read(studioApiProvider);
    final done = await attempt(context, () async {
      was == null ? await api.post(_path, {...body, 'projectId': ref.read(selectedProjectIdProvider)}) : await api.put('$_path/${was['id']}', body, was['version']);
    });
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (done) _dirty = false;
    });
    if (done) {
      ref.invalidate(projectListProvider(_path));
      Navigator.pop(context);
    }
  }

  Future<void> _question([int? k]) => openForm(context, 'Doubt and decision', [
        Field('text', 'Doubt', required: true, max: 500, initial: k == null ? null : _questions[k]['text']),
        Field('answer', 'Answer', max: 1000, initial: k == null ? null : _questions[k]['answer']),
        Field('decision', 'Decision', kind: FieldKind.choice, required: true, options: _decisions, initial: k == null ? 'open' : _questions[k]['decision']),
      ], (v) async => setState(() {
            _questions = k == null ? [..._questions, v] : [for (final (j, q) in _questions.indexed) j == k ? v : q];
            _dirty = true;
          }), save: 'Keep');

  Widget _sheet(bool edit, String Function(String) label) => AspectRatio(
        aspectRatio: _shape,
        child: LayoutBuilder(builder: (_, box) {
          final w = box.maxWidth, h = box.maxHeight;
          double f(String k) => asDouble(_frame[k])!;
          return GestureDetector(
            onTapUp: edit ? (d) => _tap(Offset((d.localPosition.dx / w).clamp(0, 1), (d.localPosition.dy / h).clamp(0, 1))) : null,
            child: DecoratedBox(
              decoration: BoxDecoration(color: Colors.white, border: Border.all(color: BrandColors.border)),
              child: Stack(clipBehavior: Clip.none, children: [
                if (_picture != null) Positioned.fill(child: Image.memory(_picture!, fit: BoxFit.fill, semanticLabel: 'Your drawing')),
                Positioned(
                  left: f('x') * w, top: f('y') * h, width: f('w') * w, height: f('h') * h,
                  child: IgnorePointer(
                    child: Column(children: [
                      for (var r = 0; r < 3; r++)
                        Expanded(
                          child: Row(children: [
                            for (final c in vastuCells(_top).skip(r * 3).take(3))
                              Expanded(
                                child: Container(
                                  padding: const EdgeInsets.all(4),
                                  alignment: Alignment.topLeft,
                                  decoration: BoxDecoration(border: Border.all(color: BrandColors.secondary.withValues(alpha: .6))),
                                  child: Text(c, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: good)),
                                ),
                              ),
                          ]),
                        ),
                    ]),
                  ),
                ),
                if (_corner != null) Positioned(left: _corner!.dx * w - 6, top: _corner!.dy * h - 6, child: const CircleAvatar(radius: 6, backgroundColor: BrandColors.accent)),
                for (final (k, r) in _rooms.indexed)
                  Positioned(
                    left: asDouble(r['x'])! * w, top: asDouble(r['y'])! * h,
                    child: FractionalTranslation(
                      translation: const Offset(-.5, -.5),
                      child: IgnorePointer(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                          decoration: BoxDecoration(
                              color: _verdicts[_findings?.elementAtOrNull(k)?['verdict']]?.$2 ?? BrandColors.primary, borderRadius: BorderRadius.circular(99), border: Border.all(color: Colors.white, width: 1.5)),
                          child: Text(label(r['kind'] as String), style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w600)),
                        ),
                      ),
                    ),
                  ),
              ]),
            ),
          );
        }),
      );

  @override
  Widget build(BuildContext context) {
    final guide = ref.watch(studioListProvider('/vastu/guide')).valueOrNull ?? const <Json>[];
    String label(String key) => guide.where((g) => g['key'] == key).firstOrNull?['label'] as String? ?? key;
    final edit = canUse(ref, 'drawing:create');
    final was = widget.was;
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) async {
        if (!popped && await confirm(context, 'Leave without saving this review?', yes: 'Leave') && context.mounted) {
          setState(() => _dirty = false);
          WidgetsBinding.instance.addPostFrameCallback((_) => Navigator.pop(this.context));
        }
      },
      child: Scaffold(
        appBar: WorkspaceBar(section: 'Vastu review', title: Text(was == null ? 'New review' : was['name'] as String, overflow: TextOverflow.ellipsis)),
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
            TextField(controller: _name, enabled: edit, maxLength: 120, onChanged: (_) => setState(() => _dirty = true), decoration: const InputDecoration(labelText: 'Floor or unit', counterText: '')),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _top,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Direction at the top of the drawing'),
              hint: const Text('Look for the north arrow'),
              items: [for (final d in vastuDirections.entries) DropdownMenuItem(value: d.key, child: Text(d.value))],
              onChanged: edit ? (v) => _change(() => _top = v) : null,
            ),
            const SizedBox(height: 12),
            _sheet(edit, label),
            if (edit) ...[
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_outline ? (_corner == null ? 'Tap one corner of the building.' : 'Now tap the opposite corner.') : 'Tap the plan to mark a room. The grid should cover the building only.', style: soft),
              ),
              Wrap(spacing: 8, children: [
                TextButton.icon(icon: const Icon(Icons.image_outlined), label: Text(_picture == null ? 'Add a picture of the plan' : 'Change picture'), onPressed: _pick),
                TextButton.icon(
                    icon: const Icon(Icons.crop_free),
                    label: Text(_outline ? 'Cancel outline' : 'Mark the building outline'),
                    onPressed: () => setState(() {
                          _outline = !_outline;
                          _corner = null;
                        })),
              ]),
            ],
            heading(_findings == null ? 'Rooms' : _summary(_findings)),
            if (_rooms.isEmpty) const Text('No rooms marked yet.', style: soft),
            if (_rooms.isNotEmpty && _top == null) const Padding(padding: EdgeInsets.only(bottom: 8), child: Text('Choose the direction above to see the results.', style: soft)),
            for (final (k, r) in _rooms.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: AppCard(
                  padding: const EdgeInsets.fromLTRB(16, 10, 6, 10),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(label(r['kind'] as String), style: strong),
                        if (_findings?.elementAtOrNull(k) case final Json f) Text(f['text'] as String, style: TextStyle(fontSize: 14, color: _verdicts[f['verdict']]!.$2)),
                      ]),
                    ),
                    if (edit)
                      IconButton(tooltip: 'Remove ${label(r['kind'] as String)}', icon: const Icon(Icons.close), onPressed: () => _change(() => _rooms = [for (final (j, x) in _rooms.indexed) if (j != k) x])),
                  ]),
                ),
              ),
            heading('Doubts and decisions'),
            for (final (k, q) in _questions.indexed)
              RowCard(
                title: q['text'] as String,
                detail: [_decisions[q['decision']], q['answer']].whereType<String>().join('. '),
                trailing: edit
                    ? IconButton(
                        tooltip: 'Remove doubt',
                        icon: const Icon(Icons.close),
                        onPressed: () => setState(() {
                              _questions = [for (final (j, x) in _questions.indexed) if (j != k) x];
                              _dirty = true;
                            }))
                    : null,
                onTap: edit ? () => _question(k) : null,
              ),
            if (edit) ...[
              OutlinedButton(onPressed: _questions.length >= 50 ? null : _question, child: const Text('Add a doubt')),
              const SizedBox(height: 16),
              FilledButton(onPressed: _busy || _name.text.trim().isEmpty || (was != null && !_dirty) ? null : _save, child: const Text('Save review')),
              const Padding(padding: EdgeInsets.only(top: 8), child: Text('The picture itself is not saved. The web app can also read room names from a PDF.', style: soft)),
              if (was != null)
                TextButton(
                  onPressed: () async {
                    if (await confirm(context, 'Delete this review? This cannot be undone.') && context.mounted && await attempt(context, () => ref.read(studioApiProvider).delete('$_path/${was['id']}'))) {
                      ref.invalidate(projectListProvider(_path));
                      if (!context.mounted) return;
                      setState(() => _dirty = false);
                      WidgetsBinding.instance.addPostFrameCallback((_) => Navigator.pop(this.context));
                    }
                  },
                  child: const Text('Delete review', style: TextStyle(color: bad)),
                ),
            ],
          ]),
        ),
      ),
    );
  }
}
