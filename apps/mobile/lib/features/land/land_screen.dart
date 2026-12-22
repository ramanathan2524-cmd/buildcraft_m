import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:maplibre_gl/maplibre_gl.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/env.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'build_check.dart';
import 'land_repository.dart';
import 'plot_form.dart';

const _plain = '{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e9eeec"}}]}';
const _ownerColours = {
  'private': '#238674', 'company': '#3b6fb6', 'government': '#b4552d', 'temple_trust': '#8a5aa8', 'unknown': '#6b7780',
};
const _places = {
  'Chennai city': (LatLng(13.06, 80.24), 11.0),
  'Ambattur': (LatLng(13.11, 80.155), 13.0),
  'Avadi': (LatLng(13.115, 80.1), 13.0),
  'Velachery': (LatLng(12.98, 80.22), 13.5),
  'Tambaram': (LatLng(12.925, 80.118), 13.0),
  'Sholinganallur (OMR)': (LatLng(12.9, 80.228), 13.0),
  'Kelambakkam': (LatLng(12.79, 80.22), 13.0),
  'Guduvanchery': (LatLng(12.845, 80.06), 13.0),
  'Chengalpattu': (LatLng(12.69, 79.985), 13.0),
  'Sriperumbudur': (LatLng(12.968, 79.95), 13.0),
  'Kancheepuram': (LatLng(12.835, 79.7), 13.0),
  'Tiruvallur': (LatLng(13.14, 79.91), 13.0),
  'All Tamil Nadu': (LatLng(10.9, 78.4), 6.0),
};

Color _hex(String s) => Color(int.parse('FF${s.substring(1)}', radix: 16));
String _colour(Plot p) => _ownerColours[p.ownerType] ?? '#6b7780';

/// Tamil Nadu map with the team's land register: owner, patta and guideline value.
class LandScreen extends ConsumerStatefulWidget {
  const LandScreen({super.key, this.mapBuilder});

  /// Replaces the native map in widget tests.
  final WidgetBuilder? mapBuilder;

  @override
  ConsumerState<LandScreen> createState() => _LandScreenState();
}

class _LandScreenState extends ConsumerState<LandScreen> {
  final _search = TextEditingController();
  Timer? _debounce, _styleTimeout;
  String _query = '';
  MapLibreMapController? _map;
  bool _styled = false, _usePlain = false, _tilted = false;

  @override
  void initState() {
    super.initState();
    _styleTimeout = Timer(const Duration(seconds: 15), () {
      if (mounted && !_styled) setState(() => _usePlain = true);
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _styleTimeout?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onSearch(String text) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) setState(() => _query = text.trim());
    });
  }

  List<Plot> get _plots => ref.read(plotsProvider(_query)).valueOrNull ?? const [];

  Future<void> _onStyle() async {
    final map = _map;
    if (map == null) return;
    _styleTimeout?.cancel();
    try {
      await map.addGeoJsonSource('plots', plotFeatures(_plots, _colour, points: false));
      await map.addGeoJsonSource('plot-points', plotFeatures(_plots, _colour, points: true));
      await map.addFillLayer('plots', 'plot-fill', const FillLayerProperties(fillColor: ['get', 'colour'], fillOpacity: 0.4), enableInteraction: false);
      await map.addLineLayer('plots', 'plot-line', const LineLayerProperties(lineColor: ['get', 'colour'], lineWidth: 2), enableInteraction: false);
      await map.addCircleLayer(
          'plot-points',
          'plot-dot',
          const CircleLayerProperties(
            circleColor: ['get', 'colour'],
            circleRadius: ['step', ['zoom'], 7, 15.5, ['case', ['get', 'drawn'], 0, 9]],
            circleStrokeColor: '#ffffff',
            circleStrokeWidth: ['step', ['zoom'], 2, 15.5, ['case', ['get', 'drawn'], 0, 2]],
          ),
          enableInteraction: false);
      if (!_usePlain) {
        await map.addSymbolLayer('plot-points', 'plot-label',
            const SymbolLayerProperties(textField: ['get', 'label'], textFont: ['Noto Sans Regular'], textSize: 13, textHaloColor: '#ffffff', textHaloWidth: 1.5),
            minzoom: 15.5, enableInteraction: false);
      }
      _styled = true;
      await _draw(_plots);
    } catch (_) {/* the list below the map still shows every plot */}
  }

  Future<void> _draw(List<Plot> plots) async {
    if (!_styled) return;
    try {
      await _map!.setGeoJsonSource('plots', plotFeatures(plots, _colour, points: false));
      await _map!.setGeoJsonSource('plot-points', plotFeatures(plots, _colour, points: true));
    } catch (_) {}
  }

  Future<void> _onTap(LatLng at) async {
    final zoom = _map?.cameraPosition?.zoom ?? 10;
    final hit = plotAt(_plots, at.latitude, at.longitude, zoom);
    if (hit != null) _show(hit);
  }

  void _go(Plot p) {
    final b = p.bounds;
    if (b != null) {
      _map?.animateCamera(CameraUpdate.newLatLngBounds(
          LatLngBounds(southwest: LatLng(b.sw[1] - .0002, b.sw[0] - .0002), northeast: LatLng(b.ne[1] + .0002, b.ne[0] + .0002)),
          left: 40, right: 40, top: 40, bottom: 40));
    } else if (p.lat != null && p.lng != null) {
      _map?.animateCamera(CameraUpdate.newLatLngZoom(LatLng(p.lat!, p.lng!), 16.5));
    }
  }

  void _show(Plot p) {
    _go(p);
    showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        showDragHandle: true,
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.75), // keep the map in view
        builder: (_) => PlotSheet(p));
  }

  Future<void> _add([LatLng? at]) async {
    if (!ref.read(landAccessProvider('land:manage'))) return;
    final saved = await Navigator.of(context).push<Plot>(
        MaterialPageRoute(builder: (_) => PlotFormScreen(at: at == null ? null : (at.latitude, at.longitude))));
    if (saved == null || !mounted) return;
    _debounce?.cancel();
    _search.clear();
    setState(() => _query = '');
    ref.invalidate(plotsProvider);
    _show(saved);
  }

  @override
  Widget build(BuildContext context) {
    final canAdd = ref.watch(landAccessProvider('land:manage'));
    final plots = ref.watch(plotsProvider(_query));
    ref.listen(plotsProvider(_query), (_, next) {
      if (next.hasValue) _draw(next.requireValue);
    });
    return Scaffold(
      appBar: WorkspaceBar(section: 'Design & delivery', title: const Text('Land map'), actions: [
        IconButton(
          tooltip: _tilted ? 'Flat view' : '3D view',
          icon: Icon(_tilted ? Icons.map_outlined : Icons.view_in_ar_outlined),
          onPressed: () {
            setState(() => _tilted = !_tilted);
            _map?.animateCamera(CameraUpdate.tiltTo(_tilted ? 55 : 0));
          },
        ),
        PopupMenuButton<String>(
          tooltip: 'Go to a place',
          icon: const Icon(Icons.near_me_outlined),
          onSelected: (name) {
            final (at, zoom) = _places[name]!;
            _map?.animateCamera(CameraUpdate.newLatLngZoom(at, zoom));
          },
          itemBuilder: (_) => [for (final n in _places.keys) PopupMenuItem(value: n, child: Text(n))],
        ),
      ]),
      floatingActionButton: canAdd
          ? FloatingActionButton.extended(
              onPressed: _add, icon: const Icon(Icons.add_location_alt_outlined), label: const Text('Add plot'))
          : null,
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
          child: TextField(
            controller: _search,
            onChanged: _onSearch,
            textInputAction: TextInputAction.search,
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Survey, patta or village'),
          ),
        ),
        Expanded(flex: 3, child: widget.mapBuilder?.call(context) ?? _mapView()),
        if (_usePlain)
          const Padding(padding: EdgeInsets.all(8), child: Text('The background map could not be loaded.', style: TextStyle(fontSize: 13))),
        const _Legend(),
        Expanded(
          flex: 2,
          child: plots.when(
            loading: () => const LoadingState(),
            error: (e, _) => ErrorStateView(message: friendlyError(e), onRetry: () => ref.invalidate(plotsProvider(_query))),
            data: (list) => list.isEmpty
                ? EmptyState(
                    icon: Icons.landscape_outlined,
                    title: _query.isEmpty ? 'No plots yet' : 'No plots match',
                    message: _query.isEmpty ? (canAdd ? 'Hold a spot on the map, or use Add plot.' : 'Plots your team adds appear here.') : null)
                : ListView.separated(
                    padding: EdgeInsets.only(bottom: canAdd ? 88 : 0), // room for the button
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (_, i) {
                      final p = list[i];
                      return ListTile(
                        leading: Icon(Icons.crop_square_rounded, color: _hex(_colour(p))),
                        title: Text(p.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text('${p.village}, ${areaShort(p.extentSqm)}\n${p.statusLabel}'),
                        isThreeLine: true,
                        trailing: Text(p.value == null ? 'No value' : rupees(p.value!)),
                        onTap: () => _show(p),
                      );
                    },
                  ),
          ),
        ),
      ]),
    );
  }

  Widget _mapView() => MapLibreMap(
        key: ValueKey(_usePlain),
        styleString: _usePlain ? _plain : Env.mapStyleUrl,
        initialCameraPosition: const CameraPosition(target: LatLng(13.03, 80.2), zoom: 9.3),
        cameraTargetBounds: CameraTargetBounds(LatLngBounds(southwest: const LatLng(7.8, 75.5), northeast: const LatLng(14, 81.2))),
        minMaxZoomPreference: const MinMaxZoomPreference(5.5, 21),
        trackCameraPosition: true,
        onMapCreated: (c) {
          _map = c;
          _styled = false;
        },
        onStyleLoadedCallback: _onStyle,
        onMapClick: (_, at) => _onTap(at),
        onMapLongClick: (_, at) => _add(at),
        gestureRecognizers: const {Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new)},
      );
}

/// The plot under a tap: inside an outline, else the closest dot within about 24 px.
Plot? plotAt(List<Plot> plots, double lat, double lng, double zoom) {
  for (final p in plots) {
    for (final polygon in (p.geometry?['coordinates'] as List? ?? const [])) {
      final rings = polygon as List;
      if (_inside(rings.first as List, lng, lat) && !rings.skip(1).any((hole) => _inside(hole as List, lng, lat))) return p;
    }
  }
  final reach = 24 * 360 / (512 * (1 << zoom.floor()) * (1 + zoom - zoom.floor()));
  Plot? best;
  var bestDistance = reach * reach;
  for (final p in plots) {
    if (p.lat == null || p.lng == null) continue;
    final dx = p.lng! - lng, dy = p.lat! - lat, d = dx * dx + dy * dy;
    if (d < bestDistance) {
      bestDistance = d;
      best = p;
    }
  }
  return best;
}

bool _inside(List ring, double x, double y) {
  var inside = false;
  for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    final xi = (ring[i][0] as num).toDouble(), yi = (ring[i][1] as num).toDouble();
    final xj = (ring[j][0] as num).toDouble(), yj = (ring[j][1] as num).toDouble();
    if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

class _Legend extends StatelessWidget {
  const _Legend();
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: Wrap(spacing: 14, runSpacing: 4, children: [
          for (final t in ownerTypes.entries)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 11, height: 11, decoration: BoxDecoration(color: _hex(_ownerColours[t.key]!), borderRadius: BorderRadius.circular(3))),
              const SizedBox(width: 5),
              Text(t.value, style: const TextStyle(fontSize: 12)),
            ]),
        ]),
      );
}

class PlotSheet extends StatelessWidget {
  const PlotSheet(this.plot, {super.key});
  final Plot plot;

  @override
  Widget build(BuildContext context) {
    Widget link(String label, String url) =>
        TextButton(onPressed: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication), child: Text(label));
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Text(plot.title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text(plot.place, style: const TextStyle(color: BrandColors.textMuted)),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: BrandColors.secondary.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Guideline value', style: TextStyle(fontSize: 13)),
              Text(plot.value == null ? 'Not recorded' : rupees(plot.value!), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
              if (plot.valueBasis != null) Text(plot.valueBasis!, style: const TextStyle(fontSize: 13)),
            ]),
          ),
          const SizedBox(height: 8),
          DetailRow('Owner', plot.owner),
          DetailRow('Owner type', ownerTypes[plot.ownerType] ?? 'Not known'),
          DetailRow('Patta number', plot.patta),
          DetailRow('Survey number', plot.survey),
          DetailRow('Extent', areaLong(plot.extentSqm)),
          DetailRow('Land use', landUses[plot.landUse] ?? 'Other'),
          DetailRow('Record', plot.verifiedNote == null ? plot.statusLabel : '${plot.statusLabel}: ${plot.verifiedNote}'),
          BuildCheck(plot),
          const SizedBox(height: 8),
          const Text('Your team entered this plot. It is not proof of ownership. Compare it with the official records.', style: TextStyle(fontSize: 13)),
          Wrap(children: [
            link('Official patta', 'https://eservices.tn.gov.in/'),
            link('Government land map', 'https://www.tngis.tn.gov.in/apps/gi_viewer/'),
            link('Guideline values', 'https://tnreginet.gov.in/'),
          ]),
        ]),
      ),
    );
  }
}
