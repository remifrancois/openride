import { routeFromTrack, validHeight, interpolateHeights } from '@/elevation/elevation';
import { escapeXml } from '@/export/gpx';
import { jsonService } from '@/lib/request';
import { elevationGainLoss } from '@/models/activity-stats';
import type { Itinerary } from '@/models/types';
import type { RouteDescriptor } from '@/player/demo-routes';
import { haversine } from '@/ride-engine/math';
import { resamplePolyline } from '@/ride-engine/route';
import type { GeoPoint } from '@/ride-engine/types';
import { isValidLatLon } from '@/routing/geocode';
import { trackId } from '@/routing/gpx';

const router = jsonService(1200, 25000);
const nearby = jsonService(2500, 20000);
const ROUTER = import.meta.env.VITE_BROUTER_URL || 'https://brouter.de/brouter';
const OVERPASS = import.meta.env.VITE_OVERPASS_URL || 'https://overpass.openstreetmap.fr/api/interpreter';
export const MAX_STOPS = 25;
export const MAX_AVOID = 8;
export const emptyPlan = (): Itinerary => ({ stops: [], avoid: [], profile: 'fastbike', loop: false });
export type Stop = Itinerary['stops'][number];

export function stopsFor(plan: Itinerary) {
  return plan.loop && plan.stops.length > 1 ? [...plan.stops, plan.stops[0]] : plan.stops;
}

function valid(p: GeoPoint) {
  return isValidLatLon(p.lat, p.lon) && Math.abs(p.lat) <= 85;
}

export function problem(plan: Itinerary) {
  if (plan.stops.length < 2) return 'Add a start and a destination.';
  const stops = stopsFor(plan);
  if (plan.stops.length > MAX_STOPS || plan.avoid.length > MAX_AVOID) return 'Too many waypoints or areas.';
  if (!stops.every(valid) || plan.avoid.some(p => !valid(p) || !(p.radius >= 50 && p.radius <= 5000))) return 'Invalid map coordinates.';
  let total = 0;
  for (let i = 1; i < stops.length; i++) {
    const length = haversine(stops[i - 1], stops[i]);
    if (length < 10) return 'Move adjacent points at least 10 m apart.';
    if (Math.abs(stops[i - 1].lon - stops[i].lon) > 180) return 'This course crosses the date line.';
    total += length;
  }
  if (total < 30 || total > 500000) return 'Choose a route between 30 m and 500 km.';
  if (plan.profile !== 'direct' && plan.avoid.some(area => stops.some(s => haversine(area, s) < area.radius))) {
    return 'Move the waypoint outside the area to avoid.';
  }
}

function pair(p: GeoPoint) {
  return p.lon.toFixed(6) + ',' + p.lat.toFixed(6);
}

function decodeRoad(json: unknown) {
  const data = json as { features?: { geometry?: { type?: string; coordinates?: unknown } }[] };
  const geometry = data?.features?.find(f => f?.geometry?.type === 'LineString')?.geometry;
  const raw = geometry?.coordinates;
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 50000) throw new Error('No cycling route found.');
  const points: GeoPoint[] = [], heights: number[] = [];
  for (const c of raw) {
    if (!Array.isArray(c) || !valid({ lat: c[1], lon: c[0] })) throw new Error('Invalid map coordinates.');
    const point = { lat: c[1] as number, lon: c[0] as number };
    const previous = points.at(-1);
    if (previous && haversine(previous, point) > 5000) throw new Error('No cycling route found.');
    if (previous && haversine(previous, point) < 0.5) continue;
    points.push(point);
    heights.push(validHeight(c[2]) ? c[2] : NaN);
  }
  if (points.length < 2) throw new Error('No cycling route found.');
  const elevations = heights.filter(validHeight).length >= 2 ? interpolateHeights(points, heights) : undefined;
  return { points, elevations };
}

export function describe(points: GeoPoint[], elevations: number[] | undefined, loop: boolean) {
  const road = routeFromTrack(points, elevations, loop);
  const { gain, loss } = elevationGainLoss(road.vertices.map(v => v.elevationM));
  const profile = Array.from({ length: 301 }, (_, i) => {
    const distance = road.totalDistanceM * i / 300;
    return { point: road.positionAt(distance), z: road.elevationAt(distance), distance };
  });
  return { id: trackId(points, elevations), points, elevations, loop, gain, loss, length: road.totalDistanceM, profile };
}

export type Path = ReturnType<typeof describe>;

export async function planRoad(plan: Itinerary, alternative: number, signal: AbortSignal): Promise<Path> {
  const issue = problem(plan);
  if (issue) throw new Error(issue);
  const stops = stopsFor(plan);
  if (plan.profile === 'direct') {
    // Split only long straight legs to keep the route portable to GPX readers.
    const points = [stops[0]];
    for (let i = 1; i < stops.length; i++) {
      const leg = resamplePolyline([stops[i - 1], stops[i]], 500);
      points.push(...leg.slice(1).map(({ lat, lon }) => ({ lat, lon })));
    }
    return describe(points, undefined, plan.loop);
  }
  const params = new URLSearchParams({
    lonlats: stops.map(pair).join('|'), profile: plan.profile,
    alternativeidx: String(alternative), format: 'geojson',
  });
  if (plan.avoid.length) params.set('nogos', plan.avoid.map(a => pair(a) + ',' + a.radius).join('|'));
  const { points, elevations } = decodeRoad(await router(ROUTER + '?' + params, signal));
  const last = points.length - 1;
  if (haversine(points[0], stops[0]) > 1200 || haversine(points[last], stops[stops.length - 1]) > 1200 ||
    (plan.loop && haversine(points[0], points[last]) > 40)) throw new Error('Move the points closer to a cycling road.');
  if (plan.loop) {
    points[last] = points[0];
    if (elevations) elevations[last] = elevations[0];
  }
  return describe(points, elevations, plan.loop);
}

export function asCourse(path: Path, itinerary: Itinerary, name: string): RouteDescriptor {
  return {
    id: path.id, name: name.trim(), location: 'Planned route', source: 'drawn',
    points: path.points, elevations: path.elevations, terrain: path.elevations ? 'network' : 'flat',
    loop: path.loop, itinerary,
  };
}

export function toGpx(path: Path, title: string) {
  const body = path.points.map((p, i) => '<trkpt lat="' + p.lat + '" lon="' + p.lon + '">' +
    (path.elevations ? '<ele>' + path.elevations[i] + '</ele>' : '') + '</trkpt>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="OpenRide" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>' +
    escapeXml(title) + '</name><trkseg>\n' + body + '\n</trkseg></trk></gpx>';
}

export function downloadCourse(path: Path, title: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([toGpx(path, title)], { type: 'application/gpx+xml' }));
  link.download = (title.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'OpenRide') + '.gpx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

/** Insert into the nearest leg of the computed route, including the return leg. */
export function insertAt(plan: Itinerary, path: Path | undefined, stop: GeoPoint) {
  const stops = stopsFor(plan);
  if (stops.length < 2) return stops.length;
  const trace = path?.points ?? stops;
  // Project onto segments so a click just before a bend is inserted on
  // the correct side even when two vertices are hundreds of metres apart.
  function nearest(point: GeoPoint, from = 0) {
    const scale = Math.cos(point.lat * Math.PI / 180);
    let best = from, distance = Infinity;
    for (let i = Math.floor(from); i < trace.length - 1; i++) {
      const a = trace[i], b = trace[i + 1];
      const dx = (b.lon - a.lon) * scale, dy = b.lat - a.lat;
      const x = (point.lon - a.lon) * scale, y = point.lat - a.lat;
      const fraction = (x * dx + y * dy) / (dx * dx + dy * dy || 1);
      const u = Math.max(0, from - i, Math.min(1, fraction));
      const d = (x - u * dx) ** 2 + (y - u * dy) ** 2;
      if (d < distance) { distance = d; best = i + u; }
    }
    return best;
  }
  const index = nearest(stop);
  let prev = 0;
  for (let i = 1; i < stops.length - 1; i++) {
    prev = nearest(stops[i], prev);
    if (index < prev) return i;
  }
  return stops.length - 1;
}

export const places = { drinking_water: 'Drinking water', cafe: 'Café', bicycle_repair_station: 'Bicycle repair', viewpoint: 'Viewpoint' };
export type PlaceType = keyof typeof places;
export interface Poi extends GeoPoint { id: number; name?: string; type: PlaceType }

export async function findPlaces(path: Path, kind: PlaceType, signal: AbortSignal): Promise<Poi[]> {
  // Query a short polyline on explicit request. Limit the corridor on long
  // routes, then keep the closest matches to the actual rider path.
  const length = Math.min(30000, path.length);
  const samples = resamplePolyline(path.points, Math.max(100, length / 80)).filter(p => p.distanceM <= length);
  const poly = samples.map(p => p.lat.toFixed(5) + ',' + p.lon.toFixed(5)).join(',');
  const tag = kind === 'viewpoint' ? 'tourism' : 'amenity';
  const query = '[out:json][timeout:12];node["' + tag + '"="' + kind + '"](around:350,' + poly + ');out body 50;';
  const result = await nearby(OVERPASS + '?' + new URLSearchParams({ data: query }), signal) as
    { elements?: (GeoPoint & { id: number; tags?: { name?: string } })[] };
  if (!Array.isArray(result?.elements)) throw new Error('Places unavailable.');
  return result.elements.filter(p => p && valid(p) && Number.isSafeInteger(p.id))
    .map(p => ({ id: p.id, lat: p.lat, lon: p.lon, type: kind,
      name: typeof p.tags?.name === 'string' ? p.tags.name.slice(0, 80) : undefined,
      offset: Math.min(...samples.map(s => haversine(s, p))) }))
    .sort((a, b) => a.offset - b.offset).slice(0, 20);
}
