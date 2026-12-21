/** PR-ghost interpolation tests (pure functions). */
import { describe, it, expect } from 'vitest';
import { ghostKmAt, ghostTimeAtKm } from './ghost-store';
import type { RideSample } from '@/models/types';

function sample(t: number, km: number): RideSample {
  return {
    t,
    km,
    watts: 200,
    speedKmh: 30,
    velocityMps: 8.3,
    gradePercent: 0,
    elevationM: 0,
    position: { lat: 0, lon: 0 },
  };
}

const samples = [sample(0, 0), sample(10_000, 0.1), sample(20_000, 0.25), sample(30_000, 0.45)];

describe('ghost interpolation', () => {
  it('interpolates distance at time', () => {
    expect(ghostKmAt(samples, 0)).toBe(0);
    expect(ghostKmAt(samples, 5_000)).toBeCloseTo(0.05, 5);
    expect(ghostKmAt(samples, 15_000)).toBeCloseTo(0.175, 5);
    expect(ghostKmAt(samples, 99_000)).toBe(0.45); // clamped at the end
  });

  it('inverts time at distance', () => {
    expect(ghostTimeAtKm(samples, 0)).toBe(0);
    expect(ghostTimeAtKm(samples, 0.05)).toBeCloseTo(5_000, 5);
    expect(ghostTimeAtKm(samples, 0.35)).toBeCloseTo(25_000, 5);
    expect(ghostTimeAtKm(samples, 9)).toBe(30_000); // clamped
  });

  it('round-trips t → km → t', () => {
    for (const t of [2_500, 12_000, 27_000]) {
      expect(ghostTimeAtKm(samples, ghostKmAt(samples, t))).toBeCloseTo(t, 3);
    }
  });

  it('handles empty and single-sample inputs', () => {
    expect(ghostKmAt([], 1000)).toBe(0);
    expect(ghostTimeAtKm([sample(0, 0)], 5)).toBe(0);
  });
});
