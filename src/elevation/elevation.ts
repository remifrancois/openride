/**
 * Elevation smoothing + providers + route assembly (ride-engine-spec.md §5).
 *
 * Raw elevation is noisy; a point-to-point grade at 10 m amplifies that noise
 * and makes the trainer "pump". We smooth elevation BEFORE deriving grade
 * (§5.2), then derive grade over a window inside the Route (§5.3).
 */

import type { GeoPoint, RouteVertex } from '@/ride-engine/types';
import { jsonService } from '@/lib/request';
import { movingAverage } from '@/ride-engine/math';
import {
  PolylineRoute,
  resamplePolyline,
  withCumulativeDistances,
  DEFAULT_STEP_M,
  type RouteOptions,
} from '@/ride-engine/route';
import type { ElevationProvider } from './types';

export const DEFAULT_SMOOTHING_WINDOW = 7; // ~70 m at STEP 10 m

/** Spatial smoothing of an elevation profile (§5.2). */
export function smoothElevations(
  elevations: number[],
  windowSize = DEFAULT_SMOOTHING_WINDOW,
): number[] {
  return movingAverage(elevations, windowSize);
}

/** Fallback provider — flat terrain (elevation 0, grade 0), used on failure (§5.5). */
export class FlatElevationProvider implements ElevationProvider {
  async sample(points: GeoPoint[]): Promise<number[]> {
    return points.map(() => 0);
  }
}

/** Synthetic provider from a function of the point — handy for tests/demos. */
export class FunctionElevationProvider implements ElevationProvider {
  constructor(private readonly fn: (p: GeoPoint, index: number) => number) {}
  async sample(points: GeoPoint[]): Promise<number[]> {
    return points.map((p, i) => this.fn(p, i));
  }
}

const fetchHeights = jsonService(1100);
const METEO = 'https://api.open-meteo.com/v1/elevation';

/** Optional online terrain. A configured server speaks OpenTopoData. */
export class OpenTopoDataProvider implements ElevationProvider {
  constructor(
    private readonly endpoint = import.meta.env.VITE_ELEVATION_URL || METEO,
    private readonly batchSize = 100,
    private readonly signal?: AbortSignal,
  ) {}

  async sample(points: GeoPoint[]): Promise<number[]> {
    const out: number[] = [];
    const size = Math.min(100, Math.max(1, Math.floor(this.batchSize)));
    for (let i = 0; i < points.length; i += size) {
      if (this.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const batch = points.slice(i, i + size);
      const params = this.endpoint === METEO
        ? 'latitude=' + batch.map(p => p.lat.toFixed(5)).join(',') +
          '&longitude=' + batch.map(p => p.lon.toFixed(5)).join(',')
        : 'locations=' + batch.map(p => p.lat.toFixed(5) + ',' + p.lon.toFixed(5)).join('|');
      const json = (await fetchHeights(this.endpoint + '?' + params, this.signal)) as {
        elevation?: Array<number | null>;
        results?: Array<{ elevation?: number | null }>;
      };
      const heights = json.elevation ?? json.results?.map(row => row?.elevation);
      if (!Array.isArray(heights) || heights.length !== batch.length) throw new Error('Missing elevation data.');
      for (const z of heights) out.push(validHeight(z) ? z : NaN);
    }
    // A missing point can be interpolated. A whole failed batch must
    // never turn into a cliff down to sea level.
    if (out.filter(Number.isFinite).length < out.length * 0.8) throw new Error('Incomplete elevation data.');
    return interpolateHeights(points, out);
  }
}

export function validHeight(z: unknown): z is number {
  return typeof z === 'number' && Number.isFinite(z) && z >= -500 && z < 9000;
}

/** Interpolate by distance along the road, preserving both endpoints. */
export function interpolateHeights(points: GeoPoint[], heights: number[], targets?: number[]): number[] {
  if (heights.length !== points.length) throw new Error('Elevation count mismatch.');
  const track = withCumulativeDistances(points);
  const known = track.map((v, i) => ({ d: v.distanceM, z: heights[i] })).filter(p => validHeight(p.z));
  if (!known.length) throw new Error('No usable height readings.');
  let i = 0;
  return (targets ?? track.map(p => p.distanceM)).map(d => {
    while (i + 1 < known.length && known[i + 1].d < d) i++;
    const a = known[i];
    const b = known[i + 1];
    if (!b || b.d === a.d || d <= a.d) return a.z;
    return a.z + (b.z - a.z) * ((d - a.d) / (b.d - a.d));
  });
}

/** Bounded number of lookups independent of raw GPX/OSRM point density. */
export async function onlineProfile(points: GeoPoint[], signal?: AbortSignal): Promise<number[]> {
  const track = withCumulativeDistances(points);
  const length = track.at(-1)?.distanceM ?? 0;
  const step = Math.max(100, length / 298);
  const sparse = resamplePolyline(points, step);
  const elevations = await new OpenTopoDataProvider(undefined, 100, signal).sample(sparse);
  const source = sparse.map((p, i) => ({ d: p.distanceM, z: elevations[i] }));
  let i = 0;
  return track.map(point => {
    while (i + 1 < source.length && source[i + 1].d < point.distanceM) i++;
    const a = source[i];
    const b = source[i + 1];
    return !b || b.d === a.d ? a.z : a.z + (b.z - a.z) * (point.distanceM - a.d) / (b.d - a.d);
  });
}

/** Continuous terrain for GPX tracks and the built-in courses. */
export function routeFromTrack(points: GeoPoint[], elevations: number[] | undefined, loop = false): PolylineRoute {
  const vertices = resamplePolyline(points, DEFAULT_STEP_M);
  const total = vertices.at(-1)?.distanceM ?? 0;
  if (total < 30 || total > 500_000) throw new Error('Choose a route between 30 m and 500 km.');
  const z = elevations ? interpolateHeights(points, elevations, vertices.map(p => p.distanceM)) : vertices.map(() => 0);
  // A symmetric triangular filter takes out GPS/DEM jitter without moving
  // a crest along the route. Wrap the window around a closed course.
  const extent = Math.min(8, Math.floor((z.length - 1) / 2));
  function height(i: number) {
    if (loop) return z[(i + z.length - 1) % (z.length - 1)];
    if (i < 0) return 2 * z[0] - z[-i];
    if (i >= z.length) return 2 * z[z.length - 1] - z[2 * (z.length - 1) - i];
    return z[i];
  }
  const route = vertices.map((p, i) => {
    if (!loop && (i === 0 || i === vertices.length - 1)) return { ...p, elevationM: z[i] };
    let sum = 0;
    for (let j = -extent; j <= extent; j++) sum += height(i + j) * (extent + 1 - Math.abs(j));
    return { ...p, elevationM: sum / (extent + 1) ** 2 };
  });
  return new PolylineRoute(route, { loop, gradeWindowM: 50, maxGradePercent: 30 });
}

export interface BuildRouteOptions extends RouteOptions {
  stepM?: number;
  smoothingWindow?: number;
}

/**
 * End-to-end route assembly: resample → sample elevation → smooth → build Route.
 * Falls back to a flat profile if the provider throws (spec §5.5).
 */
export async function buildRouteWithElevation(
  points: GeoPoint[],
  provider: ElevationProvider,
  opts: BuildRouteOptions = {},
): Promise<PolylineRoute> {
  const stepM = opts.stepM ?? DEFAULT_STEP_M;
  const resampled = resamplePolyline(points, stepM);

  let elevations: number[];
  try {
    elevations = await provider.sample(resampled.map((p) => ({ lat: p.lat, lon: p.lon })));
    if (elevations.length !== resampled.length || !elevations.every(validHeight)) {
      throw new Error('elevation count mismatch');
    }
  } catch {
    elevations = resampled.map(() => 0);
  }

  const smoothed = smoothElevations(elevations, opts.smoothingWindow ?? DEFAULT_SMOOTHING_WINDOW);

  const vertices: RouteVertex[] = resampled.map((p, i) => ({
    lat: p.lat,
    lon: p.lon,
    distanceM: p.distanceM,
    elevationM: smoothed[i] ?? 0,
  }));

  return new PolylineRoute(vertices, opts);
}

/** A timed workout can exceed a one-way course. Turn around at the end so
 * power, grade, elevation and position remain continuous on each return. */
export function outAndBack(route: PolylineRoute): PolylineRoute {
  if (route.loop) return route;
  const back = route.vertices.slice(0, -1).reverse().map(v => ({
    ...v,
    distanceM: 2 * route.totalDistanceM - v.distanceM,
  }));
  return new PolylineRoute([...route.vertices, ...back], { loop: true, gradeWindowM: 50, maxGradePercent: 30 });
}
