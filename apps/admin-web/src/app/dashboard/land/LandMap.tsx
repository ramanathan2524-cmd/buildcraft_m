'use client';

import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibre, Marker, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Plot, ProjectSite } from '@/lib/api';
import { surveyNo } from './format';

const STYLE = process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';
/** Shown when the background map cannot be reached, so plots stay usable. */
const PLAIN: StyleSpecification = {
  version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9eeec' } }],
};
const CHENNAI: [number, number] = [80.2, 13.03];

export type Point = [number, number];
export type ColourBy = 'owner' | 'status' | 'use';
export const COLOURS: Record<ColourBy, Record<string, [string, string]>> = {
  owner: {
    private: ['#238674', 'Private'], company: ['#3b6fb6', 'Company'], government: ['#b4552d', 'Government'],
    temple_trust: ['#8a5aa8', 'Temple or trust'], unknown: ['#6b7780', 'Not known'],
  },
  status: { verified: ['#238674', 'Verified'], unverified: ['#b98217', 'Not verified'], disputed: ['#c0392b', 'Disputed'] },
  use: {
    residential: ['#b98217', 'Residential'], commercial: ['#3b6fb6', 'Commercial'], industrial: ['#8a5aa8', 'Industrial'],
    agricultural: ['#4c8c2b', 'Agricultural'], institutional: ['#b4552d', 'Institutional'], other: ['#6b7780', 'Other'],
  },
};
const FIELD: Record<ColourBy, keyof Plot> = { owner: 'owner_type', status: 'record_status', use: 'land_use' };

export interface MapTarget { center?: Point; zoom?: number; plot?: Plot; at: number }

type Feature = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
const collection = (features: Feature[]) => ({ type: 'FeatureCollection', features }) as unknown as Parameters<GeoJSONSource['setData']>[0];

export function LandMap({ plots, sites, selectedId, colourBy, target, drawing, points, onPoint, onSelect, tilted }: {
  plots: Plot[]; sites: ProjectSite[]; selectedId: string | null; colourBy: ColourBy; target: MapTarget | null;
  /** While set, clicks add points instead of selecting plots. */
  drawing: boolean; points: Point[]; onPoint: (p: Point) => void; onSelect: (id: string) => void; tilted: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const lib = useRef<typeof import('maplibre-gl') | null>(null);
  const markers = useRef<Marker[]>([]);
  const [ready, setReady] = useState(0); // bumps whenever a style (re)loads and its layers exist
  const [plain, setPlain] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = useRef({ drawing, onPoint, onSelect });
  live.current = { drawing, onPoint, onSelect };

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void import('maplibre-gl').then((mod) => {
      if (gone || !box.current) return;
      const maplibre = ((mod as { default?: unknown }).default ?? mod) as typeof import('maplibre-gl');
      lib.current = maplibre;
      let m: MapLibre;
      try {
        m = new maplibre.Map({
          container: box.current, style: STYLE, center: CHENNAI, zoom: 9.6, minZoom: 5.5, maxZoom: 21,
          maxBounds: [[74.5, 7.2], [82.2, 14.6]], attributionControl: { compact: true },
        });
      } catch {
        setFailed(true); // no WebGL
        return;
      }
      map.current = m;
      m.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');
      m.addControl(new maplibre.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'top-right');
      m.addControl(new maplibre.ScaleControl(), 'bottom-left');

      let styled = false;
      const fallBack = () => { if (!styled && !gone) { styled = true; setPlain(true); m.setStyle(PLAIN); } };
      timer = setTimeout(fallBack, 12_000);
      m.on('error', () => { if (!m.isStyleLoaded() && !styled) fallBack(); });
      m.on('style.load', () => {
        styled = true;
        clearTimeout(timer);
        addLayers(m);
        setReady((n) => n + 1);
      });
      m.on('click', (e) => {
        if (live.current.drawing) { live.current.onPoint([e.lngLat.lng, e.lngLat.lat]); return; }
        const layers = ['plot-fill', 'plot-dot'].filter((l) => m.getLayer(l));
        const hit = m.queryRenderedFeatures(e.point, { layers })[0];
        if (hit) live.current.onSelect(hit.properties.id as string);
      });
      for (const layer of ['plot-fill', 'plot-dot']) {
        m.on('mouseenter', layer, () => { if (!live.current.drawing) m.getCanvas().style.cursor = 'pointer'; });
        m.on('mouseleave', layer, () => { m.getCanvas().style.cursor = live.current.drawing ? 'crosshair' : ''; });
      }
    }).catch(() => setFailed(true));
    return () => { gone = true; clearTimeout(timer); map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const shapes: Feature[] = [];
    const dots: Feature[] = [];
    for (const p of plots) {
      const colour = (COLOURS[colourBy][String(p[FIELD[colourBy]])] ?? ['#6b7780'])[0];
      const properties = { id: p.id, colour, label: surveyNo(p), selected: p.id === selectedId };
      if (p.geometry) shapes.push({ type: 'Feature', properties, geometry: p.geometry });
      if (p.lat != null && p.lng != null) {
        dots.push({ type: 'Feature', properties: { ...properties, drawn: !!p.geometry }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });
      }
    }
    m.getSource<GeoJSONSource>('plots')?.setData(collection(shapes));
    m.getSource<GeoJSONSource>('plot-points')?.setData(collection(dots));
  }, [plots, selectedId, colourBy, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const features: Feature[] = points.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
    if (points.length === 2) features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } });
    if (points.length > 2) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] } });
    m.getSource<GeoJSONSource>('draft')?.setData(collection(features));
    m.getCanvas().style.cursor = drawing ? 'crosshair' : '';
    if (drawing) m.doubleClickZoom.disable(); else m.doubleClickZoom.enable();
  }, [points, drawing, ready]);

  useEffect(() => {
    const m = map.current;
    const maplibre = lib.current;
    if (!m || !maplibre || !ready) return;
    markers.current.forEach((k) => k.remove());
    markers.current = sites.map((s) => {
      const el = document.createElement('div');
      el.className = 'land-site';
      el.textContent = s.project_name;
      return new maplibre.Marker({ element: el, anchor: 'bottom' }).setLngLat([s.lng, s.lat]).addTo(m);
    });
  }, [sites, ready]);

  useEffect(() => {
    const m = map.current;
    const maplibre = lib.current;
    if (!m || !maplibre || !ready || !target) return;
    const p = target.plot;
    if (p?.geometry) {
      const bounds = new maplibre.LngLatBounds();
      p.geometry.coordinates.flat(2).forEach((c) => bounds.extend([c[0], c[1]]));
      m.fitBounds(bounds, { padding: 120, maxZoom: 18.5 });
    } else if (p && p.lat != null && p.lng != null) m.flyTo({ center: [p.lng, p.lat], zoom: 17 });
    else if (target.center) m.flyTo({ center: target.center, zoom: target.zoom ?? 13 });
  }, [target, ready]);

  useEffect(() => { if (ready) map.current?.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -20 : 0 }); }, [tilted, ready]);

  return (
    <div className="land-map">
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      {(plain || failed) && (
        <p className="land-map-note">
          {failed ? 'This browser cannot show the map. The plot list still works.'
            : 'The background map could not be loaded. Plots are shown on a plain background.'}
        </p>
      )}
    </div>
  );
}

function addLayers(m: MapLibre) {
  const empty = collection([]);
  for (const id of ['plots', 'plot-points', 'draft']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: empty });
  m.addLayer({ id: 'plot-fill', type: 'fill', source: 'plots', paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': ['case', ['get', 'selected'], 0.6, 0.35] } });
  m.addLayer({ id: 'plot-line', type: 'line', source: 'plots', paint: { 'line-color': ['case', ['get', 'selected'], '#122d28', ['get', 'colour']], 'line-width': ['case', ['get', 'selected'], 3.5, 1.8] } });
  // Dots make plots findable when zoomed out; close up, only plots without an outline keep theirs.
  m.addLayer({
    id: 'plot-dot', type: 'circle', source: 'plot-points',
    paint: {
      'circle-color': ['get', 'colour'], 'circle-stroke-color': '#fff',
      'circle-radius': ['step', ['zoom'], ['case', ['get', 'selected'], 9, 6], 15.5, ['case', ['get', 'drawn'], 0, 8]],
      'circle-stroke-width': ['step', ['zoom'], 2, 15.5, ['case', ['get', 'drawn'], 0, 2]],
    },
  });
  if (m.getStyle().glyphs) {
    m.addLayer({
      id: 'plot-label', type: 'symbol', source: 'plot-points', minzoom: 15.5,
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 13 },
      paint: { 'text-color': '#122d28', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
    });
  }
  m.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#f4b65d', 'fill-opacity': 0.4 } });
  m.addLayer({ id: 'draft-line', type: 'line', source: 'draft', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#122d28', 'line-width': 2, 'line-dasharray': [2, 1] } });
  m.addLayer({ id: 'draft-dot', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#f4b65d', 'circle-stroke-color': '#122d28', 'circle-stroke-width': 2 } });
}
