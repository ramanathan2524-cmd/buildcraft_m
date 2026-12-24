import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/ui.dart';
import '../land/land_repository.dart' show areaShort, rupees;
import 'studio_common.dart';

const _path = '/properties';
const _sqft = 0.09290304;
const propertyStages = {'new': 'New', 'visited': 'Visited', 'papers': 'Checking papers', 'negotiating': 'Bargaining', 'bought': 'Bought', 'dropped': 'Dropped'};
const propertyKinds = {'plot': 'Plot', 'house': 'House', 'flat': 'Flat', 'building': 'Building', 'shop': 'Shop', 'farm_land': 'Farm land'};

/// "39% above the guideline value (₹1,800 a sq ft)" and so on.
List<String> priceNotes(Json p) {
  final price = asDouble(p['asking_price']), size = asDouble(p['extent_sqm']);
  if (price == null || size == null) return const [];
  final rate = price / size;
  String against(double other, String what) {
    final pct = ((rate / other - 1) * 100).round();
    return pct == 0 ? 'Same as $what' : '${pct.abs()}% ${pct > 0 ? 'above' : 'below'} $what';
  }

  final guide = asDouble(p['guideline_per_sqm']), others = asDouble(p['others_per_sqm']);
  return [
    '${money((rate * _sqft).round())} a sq ft',
    if (guide != null) '${against(guide, 'the guideline value')} (${money((guide * _sqft).round())} a sq ft)',
    if (others != null) against(others, 'the average of ${p['others']} others here'),
  ];
}

Json _input(Json p) => {
      'title': p['title'], 'kind': p['kind'], 'stage': p['stage'], 'district': p['district'], 'village': p['village'], 'surveyNo': p['survey_no'], 'askingPrice': p['asking_price'],
      'extentSqm': p['extent_sqm'], 'lat': p['lat'], 'lng': p['lng'], 'contactName': p['contact_name'], 'contactPhone': p['contact_phone'], 'link': p['link'], 'nextStep': p['next_step'],
      'nextOn': p['next_on'], 'papers': p['papers'], 'note': p['note'],
    };

List<Field> _fields([Json? p]) {
  final size = asDouble(p?['extent_sqm']);
  return [
    Field('title', 'Name', required: true, initial: p?['title'], hint: 'Corner plot near the lake'),
    Field('kind', 'Type', kind: FieldKind.choice, required: true, options: propertyKinds, initial: p?['kind'] ?? 'plot'),
    Field('district', 'District', required: true, max: 80, initial: p?['district'] ?? 'Chennai'),
    Field('village', 'Village or area', required: true, max: 120, initial: p?['village']),
    Field('askingPrice', 'Asking price (₹)', kind: FieldKind.number, initial: p?['asking_price']),
    Field('sqft', 'Size (sq ft)', kind: FieldKind.number, initial: size == null ? null : (size / _sqft * 100).round() / 100),
    Field('surveyNo', 'Survey no.', max: 60, initial: p?['survey_no']),
    Field('place', 'Location', kind: FieldKind.place, initial: p?['lat'] == null ? null : (asDouble(p!['lat'])!, asDouble(p['lng'])!)),
    Field('contactName', 'Seller or broker', initial: p?['contact_name']),
    Field('contactPhone', 'Phone', max: 40, initial: p?['contact_phone']),
    Field('link', 'Link to the advert', max: 300, initial: p?['link'], hint: 'https://'),
    Field('nextStep', 'Next step', max: 300, initial: p?['next_step'], hint: 'Visit with the surveyor'),
    Field('nextOn', 'By when', kind: FieldKind.day, initial: p?['next_on']),
    Field('note', 'Note', max: 2000, initial: p?['note']),
  ];
}

Json _values(Json v) {
  final at = v['place'] as (double, double)?;
  final size = v['sqft'] as double?;
  return {...v, 'extentSqm': size == null ? null : size * _sqft, 'lat': at?.$1, 'lng': at?.$2}
    ..remove('place')
    ..remove('sqft');
}

class PropertiesScreen extends ConsumerStatefulWidget {
  const PropertiesScreen({super.key});
  @override
  ConsumerState<PropertiesScreen> createState() => _PropertiesScreenState();
}

class _PropertiesScreenState extends ConsumerState<PropertiesScreen> {
  String _stage = 'live';
  @override
  Widget build(BuildContext context) {
    void refresh() => ref.invalidate(studioListProvider(_path));
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Management', title: Text('Property radar')),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.add),
        label: const Text('Add property'),
        onPressed: () => openForm(context, 'Add property', _fields(), (v) async {
          await ref.read(studioApiProvider).post(_path, {..._values(v), 'stage': 'new'});
          refresh();
        }),
      ),
      body: SafeArea(
        child: StudioBody(
          value: ref.watch(studioListProvider(_path)),
          onRefresh: refresh,
          builder: (all) {
            if (all.isEmpty) return const [EmptyState(icon: Icons.travel_explore, title: 'Nothing here yet', message: 'Add a property someone has offered you, or one you saw for sale.')];
            final shown = all.where((p) => _stage == 'live' ? !const ['bought', 'dropped'].contains(p['stage']) : p['stage'] == _stage).toList();
            return [
              DropdownButtonFormField<String>(
                initialValue: _stage,
                decoration: const InputDecoration(labelText: 'Show'),
                items: [const DropdownMenuItem(value: 'live', child: Text('Still deciding')), for (final s in propertyStages.entries) DropdownMenuItem(value: s.key, child: Text(s.value))],
                onChanged: (v) => setState(() => _stage = v!),
              ),
              const SizedBox(height: 12),
              if (shown.isEmpty) const Text('None at this stage.', style: soft),
              for (final p in shown)
                RowCard(
                  title: p['title'] as String,
                  detail: [
                    [p['village'], if (p['asking_price'] != null) rupees(asDouble(p['asking_price'])!)].join(', '),
                    if (p['next_on'] != null) '${p['next_step'] ?? 'Next step'}, ${shortDate(p['next_on'])}',
                  ].join('\n'),
                  trailing: _late(p) ? const StatusPill('Late', color: bad) : StatusPill(propertyStages[p['stage']]!, color: Colors.blueGrey),
                  onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => _PropertyScreen(id: p['id'] as String))),
                ),
            ];
          },
        ),
      ),
    );
  }
}

bool _late(Json p) => p['next_on'] != null && (p['next_on'] as String).compareTo(isoToday()) < 0 && !const ['bought', 'dropped'].contains(p['stage']);

class _PropertyScreen extends ConsumerStatefulWidget {
  const _PropertyScreen({required this.id});
  final String id;
  @override
  ConsumerState<_PropertyScreen> createState() => _PropertyScreenState();
}

class _PropertyScreenState extends ConsumerState<_PropertyScreen> {
  bool _busy = false;

  Future<void> _put(Json p, Json patch) async {
    if (_busy) return;
    setState(() => _busy = true);
    await attempt(context, () => ref.read(studioApiProvider).put('$_path/${widget.id}', {..._input(p), ...patch}, p['version']));
    if (!mounted) return;
    ref.invalidate(studioListProvider(_path));
    // Wait for the new version number, so the next tap is not refused.
    await ref.read(studioListProvider(_path).future).then((_) {}, onError: (_) {});
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final p = ref.watch(studioListProvider(_path)).valueOrNull?.where((x) => x['id'] == widget.id).firstOrNull;
    if (p == null) return const Scaffold(appBar: WorkspaceBar(section: 'Property radar', title: Text('Property')), body: LoadingState());
    final papers = jsonList(p['papers']);
    final price = asDouble(p['asking_price']), size = asDouble(p['extent_sqm']);
    return Scaffold(
      appBar: WorkspaceBar(section: 'Property radar', title: Text(p['title'] as String, overflow: TextOverflow.ellipsis)),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
          Text('${propertyKinds[p['kind']]} in ${p['village']}, ${p['district']}${p['survey_no'] == null ? '' : '. Survey no. ${p['survey_no']}'}', style: soft),
          const SizedBox(height: 6),
          Text(price == null ? 'Price not known' : rupees(price), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
          if (size != null) Text('for ${areaShort(size)}'),
          for (final n in priceNotes(p)) Text(n),
          const SizedBox(height: 16),
          DropdownButtonFormField<String>(
            key: ValueKey('${p['stage']}${p['version']}'),
            initialValue: p['stage'] as String,
            decoration: const InputDecoration(labelText: 'Stage'),
            items: [for (final s in propertyStages.entries) DropdownMenuItem(value: s.key, child: Text(s.value))],
            onChanged: _busy ? null : (v) => _put(p, {'stage': v}),
          ),
          if (p['next_step'] != null || p['next_on'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Text('Next: ${[p['next_step'], if (p['next_on'] != null) shortDate(p['next_on'])].whereType<String>().join(', ')}${_late(p) ? ' (late)' : ''}',
                  style: strong.copyWith(color: _late(p) ? bad : null)),
            ),
          heading('Papers, ${papers.where((x) => x['done'] == true).length} of ${papers.length} seen'),
          AppCard(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: Column(children: [
              for (final (k, x) in papers.indexed)
                CheckboxListTile(
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text(x['name'] as String),
                  value: x['done'] as bool,
                  onChanged: _busy ? null : (v) => _put(p, {'papers': [for (final (j, y) in papers.indexed) j == k ? {...y, 'done': v} : y]}),
                ),
            ]),
          ),
          const SizedBox(height: 14),
          for (final (label, key) in const [('Seller or broker', 'contact_name'), ('Phone', 'contact_phone')])
            if (p[key] != null) Fact(label, p[key] as String),
          if (p['link'] != null) SelectableText(p['link'] as String, style: soft),
          if (p['note'] != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(p['note'] as String)),
          Row(children: [
            TextButton(
              onPressed: _busy
                  ? null
                  : () => openForm(context, 'Edit property', _fields(p), (v) async {
                        await ref.read(studioApiProvider).put('$_path/${widget.id}', {..._input(p), ..._values(v)}, p['version']);
                        ref.invalidate(studioListProvider(_path));
                      }),
              child: const Text('Edit'),
            ),
            TextButton(
              onPressed: () async {
                if (await confirm(context, 'Delete "${p['title']}"? This cannot be undone. To keep it for later, mark it Dropped.') &&
                    context.mounted &&
                    await attempt(context, () => ref.read(studioApiProvider).delete('$_path/${widget.id}'))) {
                  ref.invalidate(studioListProvider(_path));
                  if (context.mounted) Navigator.pop(context);
                }
              },
              child: const Text('Delete', style: TextStyle(color: bad)),
            ),
          ]),
        ]),
      ),
    );
  }
}
