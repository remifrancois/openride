import { describe, it, expect, beforeEach } from 'vitest';
import { computeProfileStats, evaluateBadges, refreshBadges, recordRaceResult } from './badges';
import { getRepository } from './repository';
import type { Activity } from './types';

const USER = 'user-badge-test';

function activity(id: string, over: Partial<Activity['summary']> = {}): Activity {
  return {
    id,
    userId: USER,
    title: id,
    mode: 'free-ride',
    startedAt: new Date().toISOString(),
    summary: {
      distanceKm: 50,
      durationMs: 3_600_000,
      movingTimeMs: 3_600_000,
      avgSpeedKmh: 30,
      maxSpeedKmh: 45,
      avgPowerW: 200,
      maxPowerW: 520,
      normalizedPowerW: 210,
      elevationGainM: 600,
      elevationLossM: 600,
      minElevationM: 0,
      maxElevationM: 600,
      avgGradePercent: 2,
      maxGradePercent: 8,
      energyKJ: 700,
      caloriesKcal: 700,
      avgWattsPerKg: 4.2,
      ...over,
    },
    samples: [],
    routeCoords: [],
    deviceIds: ['mock'],
  };
}

describe('badges engine', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined') window.localStorage?.clear();
  });

  it('aggregates profile stats from saved activities', () => {
    const repo = getRepository(USER);
    repo.saveActivity(activity('a1', { distanceKm: 60, elevationGainM: 700, maxPowerW: 520, avgWattsPerKg: 4.2, energyKJ: 800 }));
    repo.saveActivity(activity('a2', { distanceKm: 50, elevationGainM: 500, maxPowerW: 400, avgWattsPerKg: 3.1, energyKJ: 600 }));

    const stats = computeProfileStats(USER);
    expect(stats.totalRides).toBe(2);
    expect(stats.totalDistanceKm).toBeCloseTo(110, 1);
    expect(stats.totalElevationM).toBe(1200);
    expect(stats.maxPowerW).toBe(520);
    expect(stats.bestWkg).toBeCloseTo(4.2, 2);
    expect(stats.totalEnergyKJ).toBe(1400);
  });

  it('earns data-correlated badges', () => {
    const repo = getRepository(USER);
    repo.saveActivity(activity('a1', { distanceKm: 120, elevationGainM: 1200, maxPowerW: 520, avgWattsPerKg: 4.2 }));
    const stats = computeProfileStats(USER);
    const earned = evaluateBadges(stats).map((b) => b.id);
    expect(earned).toContain('first-ride');
    expect(earned).toContain('distance-100');
    expect(earned).toContain('century'); // 120 km single ride
    expect(earned).toContain('climber-1000');
    expect(earned).toContain('power-house'); // 520 W
    expect(earned).toContain('wkg-4');
    expect(earned).not.toContain('race-winner');
  });

  it('counts race results and writes the shared profile blob', () => {
    const repo = getRepository(USER);
    repo.saveActivity(activity('a1'));
    recordRaceResult({ userId: USER, userName: 'Tester', place: 1, batchSize: 100, date: new Date().toISOString() });

    const profile = refreshBadges(USER, 'Tester');
    expect(profile.stats.races).toBe(1);
    expect(profile.stats.raceWins).toBe(1);
    expect(profile.badges.map((b) => b.id)).toContain('race-winner');
    expect(profile.badges.every((b) => typeof b.earnedAt === 'string')).toBe(true);
  });

  it('preserves earnedAt across refreshes', () => {
    const repo = getRepository(USER);
    repo.saveActivity(activity('a1'));
    const first = refreshBadges(USER, 'Tester');
    const firstRide = first.badges.find((b) => b.id === 'first-ride')!;
    const second = refreshBadges(USER, 'Tester');
    const secondRide = second.badges.find((b) => b.id === 'first-ride')!;
    expect(secondRide.earnedAt).toBe(firstRide.earnedAt);
  });
});
