import { validHeight, interpolateHeights } from '@/elevation/elevation';
import type { RouteDescriptor } from '@/player/demo-routes';
import { haversine } from '@/ride-engine/math';
import type { GeoPoint } from '@/ride-engine/types';
import { isValidLatLon } from './geocode';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_VERTICES = 50_000;

/** Stable local catalog key. The same geometry and terrain keep their history. */
export function trackId(points: GeoPoint[], elevations?: number[]): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < points.length; i++) {
    for (const value of [Math.round(points[i].lat * 1e6), Math.round(points[i].lon * 1e6),
      elevations ? Math.round(elevations[i] * 10) : -1_000_000]) {
      a = Math.imul(a ^ value, 16777619);
      b = Math.imul(b, 33) ^ value;
    }
  }
  return 'route_' + (a >>> 0).toString(36) + '_' + (b >>> 0).toString(36);
}

export async function importGpx(file: File): Promise<RouteDescriptor> {
  if (file.size > MAX_BYTES) throw new Error('Choose a GPX file smaller than 8 MB.');
  return parseGpx(await file.text(), file.name.replace(/\.gpx$/i, ''));
}

export function parseGpx(xml: string, fileName = 'Imported ride'): RouteDescriptor {
  if (xml.length > MAX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported GPX file.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.documentElement.localName !== 'gpx' || doc.getElementsByTagName('parsererror').length) {
    throw new Error('Invalid GPX. Choose a GPX track or route.');
  }
  const nodes = (tag: string) => doc.getElementsByTagNameNS('*', tag);
  const trip = nodes('trkpt').length ? nodes('trkpt') : nodes('rtept');
  if (trip.length < 2 || trip.length > MAX_VERTICES) throw new Error('Choose a track with 2 to 50,000 points.');
  const points: GeoPoint[] = [];
  const heights: number[] = [];
  let distanceM = 0;
  let previousPart: Element | null = null;
  let crossingGap = false;
  for (const node of Array.from(trip)) {
    const lat = Number(node.getAttribute('lat')?.trim() || NaN);
    const lon = Number(node.getAttribute('lon')?.trim() || NaN);
    if (!isValidLatLon(lat, lon) || Math.abs(lat) > 85) throw new Error('Invalid or unsupported GPX coordinates.');
    const prev = points.at(-1);
    const point = { lat, lon };
    if (prev) {
      const gap = haversine(prev, point);
      if (gap > 5000 || (previousPart !== node.parentElement && gap > 100) || Math.abs(prev.lon - lon) > 180) {
        crossingGap = true;
        break;
      }
      if (gap < 0.5) continue;
      distanceM += gap;
    }
    previousPart = node.parentElement;
    points.push(point);
    const height = Number(node.getElementsByTagNameNS('*', 'ele')[0]?.textContent?.trim() || NaN);
    heights.push(validHeight(height) ? height : NaN);
  }
  if (crossingGap) throw new Error('Disconnected GPX track. Import one continuous route at a time.');
  if (distanceM < 30 || distanceM > 500_000) throw new Error('Choose a GPX track between 30 m and 500 km.');
  const loop = distanceM >= 300 && haversine(points[0], points[points.length - 1]) <= 15;
  if (loop) {
    points[points.length - 1] = { ...points[0] };
    heights[heights.length - 1] = heights[0];
  }
  const elevations = heights.filter(validHeight).length >= 2 ? interpolateHeights(points, heights) : undefined;
  const track = nodes('trk')[0] ?? nodes('rte')[0];
  const name = Array.from(track?.children ?? []).find(n => n.localName === 'name')?.textContent?.trim();
  return {
    id: trackId(points, elevations),
    name: (name || fileName || 'Imported ride').slice(0, 100),
    location: 'Local GPX',
    source: 'gpx-import',
    terrain: elevations ? 'gpx' : 'flat',
    loop, points, elevations,
  };
}
