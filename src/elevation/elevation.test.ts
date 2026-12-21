import { describe, it, expect, vi } from 'vitest';
import {
  smoothElevations,
  OpenTopoDataProvider,
  FlatElevationProvider,
  FunctionElevationProvider,
  buildRouteWithElevation,
} from './elevation';
import type { GeoPoint } from '@/ride-engine/types';
import type { ElevationProvider } from './types';

// A straight ~1 km line so distance ≈ lon offset.
const line: GeoPoint[] = [
  { lat: 0, lon: 0 },
  { lat: 0, lon: 0.009 }, // ~1 km at equator
];

describe('smoothElevations', () => {
  it('reduces the variance of a noisy signal', () => {
    const noisy = Array.from({ length: 50 }, (_, i) => 100 + (i % 2 === 0 ? 5 : -5));
    const smooth = smoothElevations(noisy, 7);
    const range = (a: number[]) => Math.max(...a) - Math.min(...a);
    expect(range(smooth)).toBeLessThan(range(noisy));
  });
});

describe('buildRouteWithElevation — noisy profile', () => {
  it('keeps grade bounded/stable despite elevation noise', async () => {
    // True profile: gentle 2% climb + high-frequency noise.
    const provider = new FunctionElevationProvider((_p, i) => {
      const trueElev = i * 10 * 0.02; // 2% over 10 m steps
      const noise = (i % 2 === 0 ? 1 : -1) * 1.5; // ±1.5 m sawtooth
      return trueElev + noise;
    });
    const route = await buildRouteWithElevation(line, provider, {
      stepM: 10,
      smoothingWindow: 9,
      maxGradePercent: 20,
      gradeWindowM: 30,
    });
    // Sample grade across the middle; should stay near 2% and never spike.
    for (let d = 100; d < route.totalDistanceM - 100; d += 50) {
      const g = route.gradeAt(d);
      expect(Math.abs(g)).toBeLessThan(8); // noise would produce ~±30% unsmoothed
    }
  });
});

describe('buildRouteWithElevation — fallback', () => {
  it('falls back to flat (grade 0) when the provider throws', async () => {
    const broken: ElevationProvider = {
      async sample() {
        throw new Error('network down');
      },
    };
    const route = await buildRouteWithElevation(line, broken, { stepM: 10 });
    expect(route.gradeAt(500)).toBe(0);
  });

  it('produces a flat route from FlatElevationProvider', async () => {
    const route = await buildRouteWithElevation(line, new FlatElevationProvider(), { stepM: 10 });
    expect(route.gradeAt(300)).toBe(0);
  });
});

describe('elevation lookup', () => {
  it('interpolates missing heights and avoids passing them off as sea level', async () => {
    const points = Array.from({ length: 5 }, (_, i) => ({ lat: 45, lon: 6 + i * 0.001 }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ elevation: [800, 801, null, 803, 804] }),
    }));
    try {
      const heights = await new OpenTopoDataProvider().sample(points);
      expect(heights[2]).toBeCloseTo(802);
    } finally { vi.unstubAllGlobals(); }
  });
});
