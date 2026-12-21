import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTranslation } from '@/app/preferences';
import { TILE_ATTRIBUTION, TILE_URL } from '@/map/street-tiles';
import type { Itinerary } from '@/models/types';
import type { GeoPoint } from '@/ride-engine/types';
import { places, stopsFor, type Path, type Poi } from './routing';

type Props = {
  plan: Itinerary;
  path?: Path;
  alternatives: Path[];
  pois: Poi[];
  view?: GeoPoint[];
  hover?: GeoPoint;
  avoiding: boolean;
  onPlace: (point: GeoPoint, insert: boolean) => void;
  onMove: (index: number, point: GeoPoint, area: boolean) => void;
  onSelect: (path: Path) => void;
  onPoi: (poi: Poi) => void;
};

const pos = (p: GeoPoint): L.LatLngTuple => [p.lat, p.lon];
function point(value: L.LatLng) {
  const { lat, lng } = value.wrap();
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lng * 1e6) / 1e6 };
}

export function PlannerMap(props: Props) {
  const t = useTranslation();
  const { plan, path, alternatives, pois, view, hover, avoiding } = props;
  const container = useRef<HTMLDivElement>(null);
  const ref = useRef<L.Map>();
  const tiles = useRef<L.TileLayer>();
  const latest = useRef(props);
  const [unavailable, setUnavailable] = useState(false);
  useLayoutEffect(() => { latest.current = props; });

  useEffect(() => {
    const target = container.current!;
    const map = L.map(target, {
      minZoom: 3, maxZoom: 19, doubleClickZoom: false, zoomControl: false,
      maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1,
    }).setView([48.8566, 2.3522], 12);
    ref.current = map;
    map.attributionControl.setPrefix(false);
    // Keep configured credit as plain text. Leaflet parses attribution strings as HTML.
    const credit = document.createElement('span');
    credit.textContent = TILE_ATTRIBUTION || '';
    const raster = L.tileLayer(TILE_URL, {
      maxZoom: 19, noWrap: true,
      attribution: credit.innerHTML || '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    });
    tiles.current = raster;
    let loaded = false;
    raster.on('loading', () => { loaded = false; });
    raster.on('tileload', () => { loaded = true; setUnavailable(false); });
    raster.on('load', () => setUnavailable(!loaded));
    raster.addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    map.on('click', e => latest.current.onPlace(point(e.latlng), false));
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(target);
    return () => {
      resize.disconnect();
      raster.off();
      map.remove();
      ref.current = undefined;
    };
  }, []);

  useEffect(() => {
    const map = ref.current!;
    if (view?.length === 1) map.setView(pos(view[0]), Math.max(14, map.getZoom()), { animate: false });
    if (view && view.length > 1) map.fitBounds(L.latLngBounds(view.map(pos)), {
      paddingTopLeft: [42, 52], paddingBottomRight: [56, 76], maxZoom: 17, animate: false,
    });
  }, [view]);

  useEffect(() => {
    const map = ref.current!;
    const layer = L.layerGroup().addTo(map);
    const stops = stopsFor(plan);
    if (!path && stops.length > 1) {
      L.polyline(stops.map(pos), { color: '#334658', weight: 3, dashArray: '6 6', interactive: false }).addTo(layer);
    }
    for (const other of alternatives) {
      if (other !== path) L.polyline(other.points.map(pos), {
        color: '#586e94', weight: 5, opacity: .8, bubblingMouseEvents: false,
      }).on('click', () => latest.current.onSelect(other)).addTo(layer);
    }
    if (path) {
      const trace = path.points.map(pos);
      L.polyline(trace, { weight: 8, color: '#182c31', interactive: false }).addTo(layer);
      L.polyline(trace, { weight: 4.5, color: '#c4fa46', interactive: false }).addTo(layer);
      L.polyline(trace, { weight: 16, opacity: 0, bubblingMouseEvents: false, className: 'plan-line' })
        .on('click', e => latest.current.onPlace(point(e.latlng), true)).addTo(layer);
    }
    return () => { layer.remove(); };
  }, [plan, path, alternatives]);

  // Keep markers mounted when a calculation completes mid-drag.
  useEffect(() => {
    const map = ref.current!;
    const layer = L.layerGroup().addTo(map);
    const pin = (p: GeoPoint, i: number, area: boolean) => {
      const title = t(area ? 'Avoidance area {n}' : 'Waypoint {n}', { n: i + 1 });
      const type = area ? 'avoid' : i === 0 ? 'start' : !plan.loop && i === plan.stops.length - 1 ? 'end' : 'via';
      const icon = L.divIcon({ className: 'plan-pin pin-' + type, html: area ? '×' : String(i + 1), iconSize: [27, 27] });
      const marker = L.marker(pos(p), { draggable: true, autoPan: true, title, icon, riseOnHover: true }).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', title);
      marker.on('dragend', () => latest.current.onMove(i, point(marker.getLatLng()), area));
      marker.on('click', () => map.panTo(marker.getLatLng()));
    };
    if (plan.profile !== 'direct') plan.avoid.forEach((p, i) => {
      L.circle(pos(p), { radius: p.radius, color: '#c9313e', weight: 2, interactive: false }).addTo(layer);
      pin(p, i, true);
    });
    plan.stops.forEach((s, i) => pin(s, i, false));
    return () => { layer.remove(); };
  }, [plan, t]);

  useEffect(() => {
    const layer = L.layerGroup().addTo(ref.current!);
    for (const poi of pois) {
      const title = t('Add {place} as a waypoint', { place: poi.name ?? t(places[poi.type]) });
      const icon = L.divIcon({ className: 'plan-pin place', html: '+', iconSize: [24, 24] });
      const marker = L.marker(pos(poi), { icon, title }).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', title);
      marker.on('click', () => latest.current.onPoi(poi));
    }
    return () => { layer.remove(); };
  }, [pois, t]);

  useEffect(() => {
    if (!hover) return;
    const cursor = L.circleMarker(pos(hover), {
      radius: 6, color: '#0f2920', fillColor: '#fff', fillOpacity: 1, interactive: false,
    }).addTo(ref.current!);
    return () => { cursor.remove(); };
  }, [hover]);

  return <>
    <div ref={container} className="plan-surface" data-avoiding={avoiding} role="region" aria-label={t('Route map')} />
    <div className="plan-zoom">
      <button aria-label={t('Zoom in')} onClick={() => ref.current?.zoomIn()}>+</button>
      <button aria-label={t('Zoom out')} onClick={() => ref.current?.zoomOut()}>−</button>
    </div>
    {unavailable && <button className="plan-alert" onClick={() => tiles.current?.redraw()}>{t('Street map unavailable. Retry')}</button>}
  </>;
}
