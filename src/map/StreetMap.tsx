/**
 * MapView — MapLibre GL rendering of the route polyline and the rider avatar.
 *
 * The rider marker is updated from the reactive ride state; MapLibre
 * interpolates panning between updates for smoothness (rendering is decoupled
 * from the 10 Hz physics — spec §7).
 *
 * Camera follow: enabled by default, released the moment the rider drags the
 * map (so you can look around mid-ride), restored via the "Re-center" button.
 *
 * Tiles: defaults to the public OSM raster server for zero-config dev, but the
 * URL is configurable (VITE_TILE_URL) — production and heavy self-host use
 * must point at their own tile provider per the OSMF tile usage policy.
 */

import { usePreferences, useTranslation } from '@/app/preferences';
import { useEffect, useRef, useState } from 'react';
import maplibregl, { type Map as MlMap, type LngLatLike } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TILE_URL, TILE_ATTRIBUTION } from './street-tiles';
import { useRideStore, routePositionAt } from '@/player/ride-store';
import { useRaceStore } from '@/multiplayer/race-store';
import { useGhostStore } from '@/player/ghost-store';

const ROUTE_SOURCE = 'route';
const ROUTE_LAYER = 'route-line';
const ROUTE_CASING = 'route-casing';
const PROGRESS_SOURCE = 'route-progress';
const PROGRESS_LAYER = 'route-progress-line';
/** Camera ease duration between position updates (ms). */
const TICK_EASE_MS = 200;
/** Progress line refresh interval (ms) — cheaper than 10 Hz setData. */
const PROGRESS_MS = 1000;

function routeBounds(coords: [number, number][]) {
  const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
  for (const point of coords) bounds.extend(point);
  return bounds;
}

function routePadding(container: HTMLElement) {
  const pad = Math.min(64, container.clientHeight / 5, container.clientWidth / 6);
  return { top: pad * 2.1, bottom: pad, left: pad, right: pad };
}

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: [TILE_URL],
      tileSize: 256,
      maxzoom: 19,
      attribution: TILE_ATTRIBUTION || '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#0b1a20' } },
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-opacity': 0.85 } },
  ],
};

function riddenLine(
  coords: [number, number][], totalM: number, distanceM: number, position: { lon: number; lat: number },
): GeoJSON.Feature<GeoJSON.LineString> {
  const end = totalM > 0 ? Math.min(1, distanceM / totalM) * (coords.length - 1) : 0;
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'LineString',
      coordinates: end > 0 ? [...coords.slice(0, Math.ceil(end)), [position.lon, position.lat]] : [],
    },
  };
}

export function StreetMap({ fallback }: { fallback: () => void }) {
  const t = useTranslation();
  const light = usePreferences(s => s.theme === 'light');
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const ghostMarkerRef = useRef<maplibregl.Marker | null>(null);
  const followRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const peerMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const lastProgressAtRef = useRef(0);

  const routeCoords = useRideStore((s) => s.routeCoords);
  const totalDistanceM = useRideStore((s) => s.totalDistanceM);
  const position = useRideStore((s) => s.rideState.position);
  const distanceM = useRideStore((s) => s.rideState.distanceM);
  const status = useRideStore((s) => s.rideState.status);
  const peers = useRaceStore((s) => s.peers);
  const ghostDistanceM = useGhostStore((s) => s.ghostDistanceM);
  const ghostActive = useGhostStore((s) => s.active);

  function setFollow(on: boolean) {
    followRef.current = on;
    setFollowing(on);
  }

  // MapLibre reads translated control labels at construction.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let map: MlMap;
    try {
      const container = containerRef.current;
      const coords = useRideStore.getState().routeCoords;
      map = new maplibregl.Map({
        container, style: OSM_STYLE,
        locale: {
          'NavigationControl.ZoomIn': t('Zoom in'), 'NavigationControl.ZoomOut': t('Zoom out'),
          'Map.Title': t('Map'), 'Marker.Title': t('Map marker'),
          'AttributionControl.ToggleAttribution': t('Toggle attribution'),
        },
        bounds: routeBounds(coords),
        fitBoundsOptions: { padding: routePadding(container) },
        maxZoom: 18,
        attributionControl: { compact: false },
      });
    } catch { fallback(); return; }
    let errors = 0;
    const timeout = window.setTimeout(fallback, 12000);
    map.on('load', () => window.clearTimeout(timeout));
    map.on('error', () => { if (++errors >= 3) fallback(); });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(containerRef.current);
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    // A user drag releases the follow camera (re-enabled via the button).
    map.on('dragstart', () => setFollow(false));

    const el = document.createElement('div');
    el.className = 'rider-marker';
    el.style.cssText =
      'width:18px;height:18px;border-radius:50%;background:#c7fa4d;border:3px solid #e9ecee;box-shadow:0 0 0 4px rgba(15,109,140,0.35);';
    markerRef.current = new maplibregl.Marker({ element: el });

    const markers = peerMarkersRef.current;
    mapRef.current = map;
    return () => {
      window.clearTimeout(timeout);
      resize.disconnect();
      map.remove();
      markerRef.current = null;
      ghostMarkerRef.current = null;
      markers.clear();
      mapRef.current = null;
    };
  }, [fallback, t]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      map.setPaintProperty('bg', 'background-color', light ? '#e5eee9' : '#0b1a20');
      map.setPaintProperty('osm', 'raster-opacity', light ? 1 : 0.85);
    };
    if (map.getLayer('osm')) apply();
    else map.once('load', apply);
    return () => { map.off('load', apply); };
  }, [light, t]);

  // Draw / update the route line and fit bounds when the route changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || routeCoords.length === 0) return;

    const draw = () => {
      const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: routeCoords },
      };

      const existing = map.getSource(ROUTE_SOURCE) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
      } else {
        map.addSource(ROUTE_SOURCE, { type: 'geojson', data: geojson });
        map.addLayer({
          id: ROUTE_CASING,
          type: 'line',
          source: ROUTE_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0b1a20', 'line-width': 8 },
        });
        map.addLayer({
          id: ROUTE_LAYER,
          type: 'line',
          source: ROUTE_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#c7fa4d', 'line-width': 4 },
        });
      }

      // Map load can complete after the last tick, especially when paused.
      // Restore the current rider and line without waiting for another tick.
      const current = useRideStore.getState();
      const rider = current.rideState;
      const progress = map.getSource(PROGRESS_SOURCE) as maplibregl.GeoJSONSource | undefined;
      const ridden = riddenLine(routeCoords, current.totalDistanceM, rider.distanceM, rider.position);
      if (progress) {
        progress.setData(ridden);
      } else {
        map.addSource(PROGRESS_SOURCE, { type: 'geojson', data: ridden });
        map.addLayer({
          id: PROGRESS_LAYER,
          type: 'line',
          source: PROGRESS_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#3687a5', 'line-width': 4 },
        });
      }

      if (rider.status === 'idle') {
        map.fitBounds(routeBounds(routeCoords), { padding: routePadding(map.getContainer()), duration: 0 });
      }
      const point: LngLatLike = rider.status === 'idle' ? routeCoords[0] : [rider.position.lon, rider.position.lat];
      markerRef.current?.setLngLat(point).addTo(map);
      setFollow(true);
      lastProgressAtRef.current = 0;
    };

    if (map.getSource(ROUTE_SOURCE) || map.isStyleLoaded()) draw();
    else map.once('load', draw);
    return () => { map.off('load', draw); };
  }, [routeCoords, t]);

  // Move the rider marker + follow camera while riding.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !markerRef.current) return;
    if (!routeCoords.length) return;
    markerRef.current.setLngLat([position.lon, position.lat]);
    if (status === 'riding' && followRef.current) {
      map.easeTo({ center: [position.lon, position.lat], pitch: 32, duration: TICK_EASE_MS, zoom: Math.max(map.getZoom(), 15) });
    }

    // Update the ridden-portion line at 1 Hz.
    const now = Date.now();
    if ((status === 'finished' || now - lastProgressAtRef.current >= PROGRESS_MS) && totalDistanceM > 0 && routeCoords.length > 1) {
      lastProgressAtRef.current = now;
      const src = map.getSource(PROGRESS_SOURCE) as maplibregl.GeoJSONSource | undefined;
      src?.setData(riddenLine(routeCoords, totalDistanceM, distanceM, position));
    }
  }, [position, status, distanceM, totalDistanceM, routeCoords]);

  // PR ghost marker (grey), positioned along the route by ghost distance.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!ghostActive || ghostDistanceM == null) {
      ghostMarkerRef.current?.remove();
      ghostMarkerRef.current = null;
      return;
    }
    const pos = routePositionAt(ghostDistanceM);
    if (!pos) return;
    if (!ghostMarkerRef.current) {
      const el = document.createElement('div');
      el.title = t('Your PR ghost');
      el.style.cssText =
        'width:14px;height:14px;border-radius:50%;background:#9aa5aa;border:2px solid #e9ecee;opacity:0.85;';
      ghostMarkerRef.current = new maplibregl.Marker({ element: el });
      ghostMarkerRef.current.setLngLat([pos.lon, pos.lat]).addTo(map);
    }
    ghostMarkerRef.current.setLngLat([pos.lon, pos.lat]);
  }, [ghostActive, ghostDistanceM, t]);

  // Sync race peer markers, positioned along the route by their distance.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = peerMarkersRef.current;
    const seen = new Set<string>();

    for (const peer of peers) {
      const pos = routePositionAt(peer.distanceM);
      if (!pos) continue;
      seen.add(peer.id);
      let marker = markers.get(peer.id);
      if (!marker) {
        const el = document.createElement('div');
        el.title = peer.name;
        el.style.cssText =
          'width:12px;height:12px;border-radius:50%;background:#a86400;border:2px solid #e9ecee;opacity:0.85;';
        marker = new maplibregl.Marker({ element: el });
        marker.setLngLat([pos.lon, pos.lat]).addTo(map);
        markers.set(peer.id, marker);
      }
      marker.setLngLat([pos.lon, pos.lat]);
    }
    for (const [id, marker] of markers) {
      if (!seen.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    }
  }, [peers, t]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="absolute inset-0" aria-label={t('Ride map')} />
      {!following && (
        <button
          onClick={() => {
            setFollow(true);
            const map = mapRef.current;
            if (map && !(position.lat === 0 && position.lon === 0)) {
              map.easeTo({ center: [position.lon, position.lat], duration: 400, zoom: Math.max(map.getZoom(), 14) });
            }
          }}
          className="absolute bottom-10 right-16 z-10 rounded-sm border border-white/20 bg-black/60 px-3 py-2 font-mono text-xs uppercase tracking-wider text-white backdrop-blur-sm hover:bg-black/80"
        >
          {t('⌖ Re-center')}
        </button>
      )}
    </div>
  );
}
