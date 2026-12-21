import { describe, it, expect, beforeEach } from 'vitest';
import {
  detectEfforts,
  leaderboard,
  addEffort,
  listEfforts,
  pruneEfforts,
  MAX_EFFORTS_PER_SEGMENT,
} from './segment-store';
import type { SegmentDef, SegmentEffort } from './models';
import type { RideSample } from '@/models/types';

function sample(t: number, km: number, watts = 200): RideSample {
  return {
    t,
    watts,
    km,
    speedKmh: 30,
    velocityMps: 8.33,
    gradePercent: 3,
    elevationM: km * 20,
    position: { lat: 0, lon: km / 100 },
  };
}

const seg: SegmentDef = {
  id: 'seg-test',
  name: 'Test Climb',
  routeId: 'r1',
  startM: 500,
  endM: 1500,
  distanceM: 1000,
  category: 'climb',
};

describe('detectEfforts', () => {
  it('times the effort over the segment distance range', () => {
    // 1 sample per 100 m, 10 s apart → 0..2000 m over 200 s.
    const samples: RideSample[] = [];
    for (let i = 0; i <= 20; i++) samples.push(sample(i * 10_000, i * 0.1, 200));
    const efforts = detectEfforts([seg], samples, {
      userId: 'u1',
      userName: 'Rider One',
      activityId: 'a1',
      date: new Date(0).toISOString(),
    });
    expect(efforts).toHaveLength(1);
    // 500m→1500m = 1000 m; at 100 m / 10 s that's 100 s.
    expect(efforts[0].timeMs).toBeCloseTo(100_000, -3);
    expect(efforts[0].segmentId).toBe('seg-test');
    expect(efforts[0].avgPowerW).toBe(200);
  });

  it('produces no effort when the ride never reaches the segment end', () => {
    const samples: RideSample[] = [];
    for (let i = 0; i <= 8; i++) samples.push(sample(i * 10_000, i * 0.1)); // only to 800 m
    const efforts = detectEfforts([seg], samples, {
      userId: 'u1',
      userName: 'One',
      activityId: 'a1',
      date: new Date().toISOString(),
    });
    expect(efforts).toHaveLength(0);
  });
});

describe('leaderboard', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined') window.localStorage?.clear();
  });

  function eff(id: string, userId: string, userName: string, timeMs: number): SegmentEffort {
    return {
      id,
      segmentId: 'segX',
      userId,
      userName,
      activityId: 'a',
      timeMs,
      avgPowerW: 250,
      avgSpeedKmh: 25,
      date: new Date().toISOString(),
    };
  }

  it('ranks each user by their PR ascending, KOM first', () => {
    addEffort(eff('e1', 'u1', 'Ana', 120_000));
    addEffort(eff('e2', 'u1', 'Ana', 110_000)); // Ana PR
    addEffort(eff('e3', 'u2', 'Ben', 105_000)); // fastest → KOM
    addEffort(eff('e4', 'u3', 'Cara', 130_000));

    const rows = leaderboard('segX');
    expect(rows).toHaveLength(3); // one row per user (PR only)
    expect(rows[0].effort.userName).toBe('Ben');
    expect(rows[0].isKom).toBe(true);
    expect(rows[0].rank).toBe(1);
    expect(rows[1].effort.userName).toBe('Ana');
    expect(rows[1].effort.timeMs).toBe(110_000); // PR, not the 120s effort
    expect(rows[2].effort.userName).toBe('Cara');
    expect(listEfforts('segX')).toHaveLength(4);
  });
});


describe('effort storage layout', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function eff(id: string, segmentId: string, userId: string, timeMs: number, date = new Date().toISOString()) {
    return {
      id,
      segmentId,
      userId,
      userName: userId,
      activityId: 'a',
      timeMs,
      avgPowerW: 250,
      avgSpeedKmh: 25,
      date,
    };
  }

  it('partitions efforts per segment (one key per segment)', () => {
    addEffort(eff('e1', 'segA', 'u1', 100_000));
    addEffort(eff('e2', 'segB', 'u1', 200_000));
    expect(JSON.parse(window.localStorage.getItem('openride-shared:segment-efforts:v2:segA')!)).toHaveLength(1);
    expect(JSON.parse(window.localStorage.getItem('openride-shared:segment-efforts:v2:segB')!)).toHaveLength(1);
    expect(listEfforts()).toHaveLength(2);
    expect(listEfforts('segA')).toHaveLength(1);
  });

  it('migrates the legacy aggregate key into per-segment keys', () => {
    window.localStorage.setItem(
      'openride-shared:segment-efforts',
      JSON.stringify([eff('e1', 'segA', 'u1', 100_000), eff('e2', 'segB', 'u2', 90_000)]),
    );
    expect(listEfforts('segA')).toHaveLength(1);
    expect(listEfforts('segB')).toHaveLength(1);
    expect(window.localStorage.getItem('openride-shared:segment-efforts')).toBeNull();
    // Leaderboards work on migrated data.
    expect(leaderboard('segB')[0].effort.userId).toBe('u2');
  });

  it('pruneEfforts keeps every rider PR and caps history', () => {
    const all = [] as ReturnType<typeof eff>[];
    // u-slow's PR is old and slow; without PR protection it would be pruned.
    all.push(eff('pr-slow', 'segA', 'u-slow', 500_000, new Date(0).toISOString()));
    for (let i = 0; i < MAX_EFFORTS_PER_SEGMENT + 50; i++) {
      all.push(eff(`e${i}`, 'segA', 'u-fast', 100_000 + i, new Date(1000 + i).toISOString()));
    }
    const pruned = pruneEfforts(all);
    expect(pruned.length).toBeLessThanOrEqual(MAX_EFFORTS_PER_SEGMENT);
    expect(pruned.some((e) => e.id === 'pr-slow')).toBe(true); // PR retained
    expect(pruned.some((e) => e.id === 'e0')).toBe(true); // u-fast PR retained
  });
});

describe('multiple traversals', () => {
  const ctx = { userId: 'u', userName: 'U', activityId: 'multi', date: new Date().toISOString(), lapLengthM: 1500 };

  it('counts exact finishes, including a complete sprint between samples', () => {
    const efforts = detectEfforts([seg], [sample(0, 0), sample(90000, 1.5), sample(135000, 3)], ctx);
    expect(efforts.map(e => [e.lap, e.timeMs, e.avgPowerW, e.avgSpeedKmh])).toEqual([
      [1, 60000, 200, 60], [2, 30000, 200, 120],
    ]);
    expect(detectEfforts([seg], [sample(0, 0.6), sample(90000, 1.5)], ctx)).toHaveLength(0);
  });

  it('keeps demo efforts off the sensor board and ignores duplicate saves', () => {
    localStorage.clear();
    const [e] = detectEfforts([seg], [sample(0, 0), sample(90000, 1.5)], { ...ctx, simulated: true });
    addEffort(e);
    addEffort(e);
    expect(leaderboard(seg.id)).toHaveLength(0);
    expect(listEfforts(seg.id)).toHaveLength(1);
    expect(leaderboard(seg.id, true)[0].effort.id).toBe(e.id);
  });
});
