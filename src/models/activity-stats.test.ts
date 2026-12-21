import { describe, it, expect } from 'vitest';
import { computeSummary, normalizedPower, elevationGainLoss, maxOf, minOf } from './activity-stats';
import type { RideSample } from './types';

describe('maxOf / minOf', () => {
  it('return extremes without spread (safe for long arrays)', () => {
    expect(maxOf([1, 9, 3])).toBe(9);
    expect(minOf([1, 9, 3])).toBe(1);
  });
  it('return 0 for empty input', () => {
    expect(maxOf([])).toBe(0);
    expect(minOf([])).toBe(0);
  });
  it('handle a very large array without throwing', () => {
    const big = new Array(200_000).fill(0).map((_, i) => i);
    expect(maxOf(big)).toBe(199_999);
  });
});

function sample(t: number, over: Partial<RideSample> = {}): RideSample {
  return {
    t,
    watts: 200,
    km: 0,
    speedKmh: 30,
    velocityMps: 30 / 3.6,
    gradePercent: 0,
    elevationM: 0,
    position: { lat: 0, lon: 0 },
    ...over,
  };
}

describe('normalizedPower', () => {
  it('equals average for constant power', () => {
    expect(normalizedPower(new Array(120).fill(200))).toBe(200);
  });
  it('exceeds average for sustained variable power (blocks longer than the 30s window)', () => {
    const variable: number[] = [];
    // 60 s at 300 W then 60 s at 100 W — variation persists through the rolling window.
    for (let i = 0; i < 60; i++) variable.push(300);
    for (let i = 0; i < 60; i++) variable.push(100);
    // average = 200; NP should be pulled up by the sustained 300 W block.
    expect(normalizedPower(variable)).toBeGreaterThan(200);
  });
  it('is 0 for empty input', () => {
    expect(normalizedPower([])).toBe(0);
  });
});

describe('elevationGainLoss', () => {
  it('accumulates gain and loss above the noise threshold', () => {
    const { gain, loss } = elevationGainLoss([0, 10, 5, 20, 0]);
    expect(gain).toBe(25); // +10, +15
    expect(loss).toBe(25); // -5, -20
  });
  it('rejects sub-threshold noise', () => {
    const { gain } = elevationGainLoss([0, 0.2, 0.1, 0.3], 0.5);
    expect(gain).toBe(0);
  });
});

describe('computeSummary', () => {
  it('returns zeros for no samples', () => {
    const s = computeSummary([]);
    expect(s.distanceKm).toBe(0);
    expect(s.durationMs).toBe(0);
  });

  it('computes distance, duration, averages and energy', () => {
    const samples: RideSample[] = [];
    for (let i = 0; i <= 10; i++) {
      samples.push(
        sample(i * 1000, {
          km: i * 0.008, // ~28.8 km/h
          watts: 200,
          speedKmh: 28.8,
          velocityMps: 8,
          elevationM: i * 2, // climbing
          cadenceRpm: 90,
        }),
      );
    }
    const s = computeSummary(samples);
    expect(s.durationMs).toBe(10000);
    expect(s.distanceKm).toBeCloseTo(0.08, 3);
    expect(s.avgPowerW).toBe(200);
    expect(s.avgCadenceRpm).toBe(90);
    expect(s.elevationGainM).toBe(20);
    // energy ~ 200 W * 10 s = 2 kJ
    expect(s.energyKJ).toBe(2);
  });

  it('computes TSS and IF when FTP is provided', () => {
    const samples: RideSample[] = [];
    for (let i = 0; i <= 3600; i += 60) {
      samples.push(sample(i * 1000, { watts: 200, km: (i * 8) / 1000 }));
    }
    const s = computeSummary(samples, { ftpWatts: 200 });
    // 1 h at FTP → IF≈1, TSS≈100
    expect(s.intensityFactor).toBeCloseTo(1, 1);
    expect(s.tss).toBeGreaterThan(90);
    expect(s.tss).toBeLessThan(110);
  });

  it('computes zones, splits, calories, VI, EF and w/kg', () => {
    const samples: RideSample[] = [];
    for (let i = 0; i <= 200; i++) {
      samples.push(
        sample(i * 1000, {
          watts: i < 100 ? 150 : 260, // Z? relative to FTP 200
          km: i * 0.008, // ~28.8 km/h -> crosses 1 km near i=125
          heartRateBpm: 140,
          elevationM: i * 0.5,
        }),
      );
    }
    const s = computeSummary(samples, { ftpWatts: 200, riderWeightKg: 70, maxHrBpm: 190 });
    expect(s.powerZonesSec).toHaveLength(7);
    expect(s.hrZonesSec).toHaveLength(5);
    // total power-zone time ≈ duration (200 s)
    expect(s.powerZonesSec!.reduce((a, b) => a + b, 0)).toBeGreaterThan(180);
    expect(s.caloriesKcal).toBeGreaterThan(0);
    expect(s.avgWattsPerKg).toBeCloseTo(s.avgPowerW / 70, 1);
    expect(s.variabilityIndex).toBeGreaterThanOrEqual(1);
    expect(s.efficiencyFactor).toBeGreaterThan(0);
    expect(s.workAboveFtpKJ).toBeGreaterThan(0);
    expect(s.splits!.length).toBeGreaterThanOrEqual(1);
    expect(s.maxElevationM).toBe(100);
  });
});

describe('continuous samples', () => {
  it('counts gradual elevation changes and ignores small reversals', () => {
    const road = Array.from({ length: 201 }, (_, i) => i * 0.1);
    expect(elevationGainLoss([...road, 19.8, 20.1, 15, 15.1, 15])).toEqual({ gain: 20, loss: 5 });
  });

  it('shares split boundaries and weights partial final seconds by duration', () => {
    const samples = [0, 90000, 110000].map((t, i) => ({
      t, km: t / 100000, watts: i === 2 ? 300 : 200,
      speedKmh: i === 2 ? 0 : 36, velocityMps: 10, gradePercent: 1,
      elevationM: t / 10000, position: { lat: 0, lon: 0 },
    }));
    const summary = computeSummary(samples);
    expect(summary.avgPowerW).toBe(209);
    expect(summary.avgSpeedKmh).toBe(36);
    expect(summary.movingTimeMs).toBe(110000);
    expect(summary.splits?.map(s => s.timeMs)).toEqual([100000, 10000]);
    expect(summary.splits?.map(s => s.avgSpeedKmh)).toEqual([36, 36]);
  });
});
