/**
 * Geocoding + routing services for the free-ride destination flow.
 *
 * - Geocoding: OpenStreetMap Nominatim (public endpoint; be gentle, one req per
 *   search). Returns candidate places.
 * - Routing: the OSRM bike backend. The store rejects an unrouted fallback
 *   so a connection failure never turns into a ride across buildings.
 */

import type { GeoPoint } from '@/ride-engine/types';
import { jsonService } from '@/lib/request';
import { haversine } from '@/ride-engine/math';

export interface GeocodeResult {
  displayName: string;
  shortName: string;
  lat: number;
  lon: number;
}

const NOMINATIM = `${(import.meta.env.VITE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '')}/search`;
const OSRM = `${(import.meta.env.VITE_OSRM_URL || 'https://routing.openstreetmap.de/routed-bike').replace(/\/$/, '')}/route/v1/driving`;

/** Nominatim is a shared public service — keep queries bounded. */
const lookup = jsonService();
const directions = jsonService();
const MAX_QUERY_LENGTH = 200;
const MAX_GEOCODE_LIMIT = 10;

/** True when a lat/lon pair is a real coordinate. External responses are untrusted. */
export function isValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
  );
}

export async function geocode(query: string, limit = 5): Promise<GeocodeResult[]> {
  const q = query.trim().slice(0, MAX_QUERY_LENGTH);
  if (!q) return [];
  const coordinates = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordinates) {
    const lat = Number(coordinates[1]);
    const lon = Number(coordinates[2]);
    return isValidLatLon(lat, lon) ? [{ lat, lon, displayName: q, shortName: q }] : [];
  }
  const capped = Math.max(1, Math.min(MAX_GEOCODE_LIMIT, Math.floor(limit)));
  const url = `${NOMINATIM}?q=${encodeURIComponent(q)}&format=jsonv2&limit=${capped}&addressdetails=0`;
  const json = (await lookup(url)) as Array<{
    display_name?: string;
    name?: string;
    lat?: string;
    lon?: string;
  }>;
  if (!Array.isArray(json)) return [];
  return json
    .slice(0, capped)
    .filter(r => r && r.lat != null && r.lon != null && String(r.lat).trim() && String(r.lon).trim())
    .map((r) => ({
      displayName: String(r.display_name ?? ''),
      shortName: typeof r.name === 'string' && r.name || String(r.display_name ?? '').split(',')[0],
      lat: Number(r.lat),
      lon: Number(r.lon),
    }))
    .filter((r) => r.displayName.length > 0 && isValidLatLon(r.lat, r.lon));
}

export interface RoutePath {
  points: GeoPoint[];
  distanceM: number;
  /** True when the OSRM route was used; false when we fell back to a straight line. */
  routed: boolean;
}

/** Straight great-circle line sampled at ~`stepM` metres between two points. */
export function straightLine(a: GeoPoint, b: GeoPoint, stepM = 50): RoutePath {
  const total = haversine(a, b);
  const n = Math.max(1, Math.min(20_000, Math.round(total / Math.max(1, stepM))));
  const points: GeoPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    points.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
  }
  return { points, distanceM: total, routed: false };
}

export async function routeBetween(a: GeoPoint, b: GeoPoint, signal = new AbortController().signal): Promise<RoutePath> {
  if (!isValidLatLon(a.lat, a.lon) || !isValidLatLon(b.lat, b.lon)) {
    throw new Error('Invalid start or destination coordinates');
  }
  const straightM = haversine(a, b);
  if (straightM < 30 || straightM > 500_000) throw new Error('Choose places between 30 m and 500 km apart.');
  const coords = `${a.lon},${a.lat};${b.lon},${b.lat}`;
  const url = `${OSRM}/${coords}?overview=full&geometries=geojson`;
  try {
    const json = (await directions(url, signal)) as {
      routes?: Array<{ distance?: number; geometry?: { coordinates?: unknown } }>;
    };
    const route = json.routes?.[0];
    const rawCoords = route?.geometry?.coordinates;
    if (!route || !Array.isArray(rawCoords) || rawCoords.length < 2 || rawCoords.length > 50_000) throw new Error('no route');
    // Validate every coordinate pair — the response is untrusted input.
    const points: GeoPoint[] = [];
    for (const c of rawCoords) {
      if (!Array.isArray(c) || c.length < 2 || c[0] == null || c[1] == null) throw new Error('malformed geometry');
      const lon = Number(c[0]);
      const lat = Number(c[1]);
      if (!isValidLatLon(lat, lon)) throw new Error('coordinate out of range');
      points.push({ lat, lon });
    }
    const distanceM = Number(route.distance);
    if (!Number.isFinite(distanceM) || distanceM < 30 || distanceM > 500_000) throw new Error('bad distance');
    return { points, distanceM, routed: true };
  } catch {
    // Fallback so the ride still works offline / when OSRM is down.
    return straightLine(a, b);
  }
}
