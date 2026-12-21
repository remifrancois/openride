import { describe, it, expect } from 'vitest';
import { haversine, clamp, lerp, Ema, SimThrottle, movingAverage } from './math';

describe('haversine', () => {
  it('is ~0 for identical points', () => {
    expect(haversine({ lat: 48.85, lon: 2.35 }, { lat: 48.85, lon: 2.35 })).toBeCloseTo(0, 6);
  });

  it('measures ~111 km per degree of latitude', () => {
    const d = haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_000);
  });

  it('matches a known Paris→London great-circle (~343 km)', () => {
    const d = haversine({ lat: 48.8566, lon: 2.3522 }, { lat: 51.5074, lon: -0.1278 });
    expect(d / 1000).toBeGreaterThan(330);
    expect(d / 1000).toBeLessThan(355);
  });
});

describe('clamp / lerp', () => {
  it('clamps', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });
  it('lerps', () => {
    expect(lerp(0, 10, 0.25)).toBe(2.5);
  });
});

describe('Ema', () => {
  it('returns the first sample unchanged', () => {
    const e = new Ema(1000);
    expect(e.push(100, 0)).toBe(100);
  });

  it('moves toward new samples but lags', () => {
    const e = new Ema(1000);
    e.push(0, 0);
    const v = e.push(100, 500); // dt=500, tau=1000 => alpha=1/3
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(100);
    expect(v).toBeCloseTo(33.33, 1);
  });

  it('converges to a constant input', () => {
    const e = new Ema(1000);
    let v = 0;
    for (let t = 0; t <= 10000; t += 100) v = e.push(200, t);
    expect(v).toBeCloseTo(200, 0);
  });
});

describe('SimThrottle', () => {
  it('fires on first call', () => {
    const t = new SimThrottle(1000, 0.3, 5000);
    expect(t.due(0, 0)).toBe(true);
  });

  it('suppresses rapid calls within the interval when grade is stable', () => {
    const t = new SimThrottle(1000, 0.3, 5000);
    t.due(0, 5);
    expect(t.due(200, 5)).toBe(false);
    expect(t.due(500, 5)).toBe(false);
  });

  it('fires again after the min interval', () => {
    const t = new SimThrottle(1000, 0.3, 250);
    t.due(0, 5);
    expect(t.due(1000, 5)).toBe(true);
  });

  it('fires early on a large grade change within the interval', () => {
    const t = new SimThrottle(1000, 0.3, 250);
    t.due(0, 5);
    expect(t.due(200, 6)).toBe(false); // change, but before earlyGap (250ms)
    expect(t.due(300, 6)).toBe(true); // change past earlyGap -> early emit
  });

  it('emits at the regular ~1Hz cadence even without change (heartbeat)', () => {
    const t = new SimThrottle(1000, 0.3, 250);
    t.due(0, 5);
    expect(t.due(500, 5)).toBe(false);
    expect(t.due(1000, 5)).toBe(true);
  });
});

describe('movingAverage', () => {
  it('smooths a noisy constant toward the mean', () => {
    const out = movingAverage([1, 3, 1, 3, 1, 3, 1], 5);
    // index 3 window = [3,1,3,1,3] -> mean 2.2 (near the true mean ~2)
    expect(out[3]).toBeCloseTo(2.2, 5);
  });
});
