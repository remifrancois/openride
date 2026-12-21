import { describe, it, expect } from 'vitest';
import {
  resamplePolyline,
  withCumulativeDistances,
  PolylineRoute,
} from './route';
import type { GeoPoint, RouteVertex } from './types';

// A near-straight east-west line at the equator: 1° lon ≈ 111.3 km.
const line: GeoPoint[] = [
  { lat: 0, lon: 0 },
  { lat: 0, lon: 0.01 }, // ~1.11 km
  { lat: 0, lon: 0.03 }, // ~3.34 km total
];

describe('withCumulativeDistances', () => {
  it('accumulates monotonically from 0', () => {
    const d = withCumulativeDistances(line);
    expect(d[0].distanceM).toBe(0);
    expect(d[1].distanceM).toBeGreaterThan(1000);
    expect(d[2].distanceM).toBeGreaterThan(d[1].distanceM);
  });
});

describe('resamplePolyline', () => {
  it('produces uniform steps and preserves total length', () => {
    const total = withCumulativeDistances(line)[2].distanceM;
    const rs = resamplePolyline(line, 10);
    // spacing ~10 m
    for (let i = 1; i < rs.length; i++) {
      const step = rs[i].distanceM - rs[i - 1].distanceM;
      expect(step).toBeLessThanOrEqual(10 + 1e-6);
    }
    expect(rs[rs.length - 1].distanceM).toBeCloseTo(total, 0);
  });

  it('handles a single point', () => {
    expect(resamplePolyline([{ lat: 1, lon: 2 }])).toHaveLength(1);
  });
});

/** Build a synthetic route with a linear climb: grade constant 5%. */
function climbRoute(loop = false): PolylineRoute {
  const verts: RouteVertex[] = [];
  for (let d = 0; d <= 1000; d += 10) {
    verts.push({ lat: 0, lon: d / 111320, distanceM: d, elevationM: 0.05 * d }); // 5% grade
  }
  return new PolylineRoute(verts, { loop, gradeWindowM: 30, maxGradePercent: 20 });
}

describe('PolylineRoute.positionAt', () => {
  it('interpolates lon along the route', () => {
    const r = climbRoute();
    const p0 = r.positionAt(0);
    const pMid = r.positionAt(500);
    const pEnd = r.positionAt(1000);
    expect(p0.lon).toBeCloseTo(0, 6);
    expect(pMid.lon).toBeGreaterThan(p0.lon);
    expect(pEnd.lon).toBeGreaterThan(pMid.lon);
  });

  it('clamps beyond the end for non-loop routes', () => {
    const r = climbRoute();
    const pEnd = r.positionAt(1000);
    const pOver = r.positionAt(5000);
    expect(pOver.lon).toBeCloseTo(pEnd.lon, 6);
  });

  it('wraps around for loop routes', () => {
    const r = climbRoute(true);
    const p0 = r.positionAt(0);
    const pWrap = r.positionAt(1010); // 1010 mod 1010? total=1000 -> wraps to 10
    expect(pWrap.lon).toBeGreaterThanOrEqual(0);
    expect(p0.lon).toBeCloseTo(0, 6);
  });
});

describe('PolylineRoute.gradeAt', () => {
  it('reports the constant climb grade (~5%)', () => {
    const r = climbRoute();
    expect(r.gradeAt(500)).toBeCloseTo(5, 1);
  });

  it('clamps to maxGradePercent', () => {
    const verts: RouteVertex[] = [];
    for (let d = 0; d <= 100; d += 10) {
      verts.push({ lat: 0, lon: d / 111320, distanceM: d, elevationM: 0.5 * d }); // 50% grade
    }
    const r = new PolylineRoute(verts, { maxGradePercent: 20 });
    expect(r.gradeAt(50)).toBe(20);
  });
});

describe('PolylineRoute.finished', () => {
  it('is true at/after the end for non-loop routes', () => {
    const r = climbRoute();
    expect(r.finished(999)).toBe(false);
    expect(r.finished(1000)).toBe(true);
    expect(r.finished(1200)).toBe(true);
  });

  it('is never finished for loop routes', () => {
    const r = climbRoute(true);
    expect(r.finished(999999)).toBe(false);
  });
});
