/**
 * OSM polyline → parameterised Route (ride-engine-spec.md §4).
 *
 *  1. Cumulative haversine distances along the input points.
 *  2. Uniform resampling at a fixed STEP (~10 m) — OSM traces have irregular
 *     spacing; a uniform profile stabilises grade and rendering.
 *  3. Elevation is attached by the elevation layer (§5); this module treats
 *     `elevationM` as already spatially smoothed and derives grade over a window.
 */

import type { GeoPoint, Route, RouteVertex } from './types';
import { haversine, clamp, lerp } from './math';

export const DEFAULT_STEP_M = 10;
export const DEFAULT_GRADE_WINDOW_M = 30;
export const DEFAULT_MAX_GRADE_PERCENT = 20;

export interface RouteOptions {
  loop?: boolean;
  gradeWindowM?: number;
  maxGradePercent?: number;
}

/** Attach cumulative curvilinear distances (m) to a list of geo points. */
export function withCumulativeDistances(
  points: GeoPoint[],
): Array<GeoPoint & { distanceM: number }> {
  const out: Array<GeoPoint & { distanceM: number }> = [];
  let acc = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) acc += haversine(points[i - 1], points[i]);
    out.push({ lat: points[i].lat, lon: points[i].lon, distanceM: acc });
  }
  return out;
}

/**
 * Resample a polyline to a uniform step by linear interpolation.
 * Returns points with cumulative `distanceM` at 0, step, 2·step, …, total.
 */
export function resamplePolyline(
  points: GeoPoint[],
  stepM = DEFAULT_STEP_M,
): Array<GeoPoint & { distanceM: number }> {
  if (!Number.isFinite(stepM) || stepM <= 0) throw new Error('Invalid route sampling step.');
  if (points.length === 0) return [];
  if (points.length === 1) return [{ ...points[0], distanceM: 0 }];

  const src = withCumulativeDistances(points);
  const total = src[src.length - 1].distanceM;
  if (!Number.isFinite(total) || total / stepM > 100_000) throw new Error('Route is too long to sample.');
  if (total === 0) return [{ ...points[0], distanceM: 0 }];

  const out: Array<GeoPoint & { distanceM: number }> = [];
  let seg = 0;
  for (let d = 0; d <= total + 1e-6; d += stepM) {
    const dd = Math.min(d, total);
    while (seg < src.length - 2 && src[seg + 1].distanceM < dd) seg++;
    const a = src[seg];
    const b = src[seg + 1];
    const span = b.distanceM - a.distanceM;
    const t = span > 0 ? (dd - a.distanceM) / span : 0;
    out.push({
      lat: lerp(a.lat, b.lat, t),
      lon: lerp(a.lon, b.lon, t),
      distanceM: dd,
    });
  }
  // Ensure the exact endpoint is present.
  if (out[out.length - 1].distanceM < total) {
    const last = src[src.length - 1];
    out.push({ lat: last.lat, lon: last.lon, distanceM: total });
  }
  return out;
}

export class PolylineRoute implements Route {
  readonly vertices: RouteVertex[];
  readonly totalDistanceM: number;
  readonly loop: boolean;
  private readonly gradeWindowM: number;
  private readonly maxGradePercent: number;

  constructor(vertices: RouteVertex[], opts: RouteOptions = {}) {
    if (vertices.length < 2) {
      throw new Error('PolylineRoute requires at least 2 vertices');
    }
    const end = vertices[vertices.length - 1].distanceM;
    if (!Number.isFinite(end) || end <= 0) throw new Error('Route must have a positive distance.');
    this.vertices = vertices;
    this.totalDistanceM = vertices[vertices.length - 1].distanceM;
    this.loop = opts.loop ?? false;
    this.gradeWindowM = opts.gradeWindowM ?? DEFAULT_GRADE_WINDOW_M;
    this.maxGradePercent = opts.maxGradePercent ?? DEFAULT_MAX_GRADE_PERCENT;
  }

  /** Normalise a distance for loop wrap-around or non-loop clamping. */
  private normalize(distanceM: number): number {
    if (this.loop && this.totalDistanceM > 0) {
      return ((distanceM % this.totalDistanceM) + this.totalDistanceM) % this.totalDistanceM;
    }
    return clamp(distanceM, 0, this.totalDistanceM);
  }

  /** Binary search for the segment index i such that v[i].distanceM <= d < v[i+1].distanceM. */
  private segmentIndex(d: number): number {
    const v = this.vertices;
    let lo = 0;
    let hi = v.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (v[mid].distanceM <= d) lo = mid;
      else hi = mid - 1;
    }
    return Math.min(lo, v.length - 2);
  }

  positionAt(distanceM: number): GeoPoint {
    const d = this.normalize(distanceM);
    const i = this.segmentIndex(d);
    const a = this.vertices[i];
    const b = this.vertices[i + 1];
    const span = b.distanceM - a.distanceM;
    const t = span > 0 ? (d - a.distanceM) / span : 0;
    return { lat: lerp(a.lat, b.lat, t), lon: lerp(a.lon, b.lon, t) };
  }

  /** Interpolated (smoothed) elevation at a curvilinear distance (m). */
  elevationAt(distanceM: number): number {
    const d = this.normalize(distanceM);
    const i = this.segmentIndex(d);
    const a = this.vertices[i];
    const b = this.vertices[i + 1];
    const span = b.distanceM - a.distanceM;
    const t = span > 0 ? (d - a.distanceM) / span : 0;
    return lerp(a.elevationM, b.elevationM, t);
  }

  gradeAt(distanceM: number): number {
    const d = this.normalize(distanceM);
    const half = this.gradeWindowM / 2;
    let d0 = d - half;
    let d1 = d + half;
    if (!this.loop) {
      d0 = clamp(d0, 0, this.totalDistanceM);
      d1 = clamp(d1, 0, this.totalDistanceM);
    }
    const dDist = d1 - d0;
    const dElev = this.elevationAt(d1) - this.elevationAt(d0);
    const g = (100 * dElev) / Math.max(dDist, 1);
    return clamp(g, -this.maxGradePercent, this.maxGradePercent);
  }

  finished(distanceM: number): boolean {
    return !this.loop && distanceM >= this.totalDistanceM;
  }
}
