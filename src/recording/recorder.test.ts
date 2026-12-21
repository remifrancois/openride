import { describe, it, expect } from 'vitest';
import { ActivityRecorder } from './recorder';
import type { RideSample } from '@/models/types';

function s(t: number, over: Partial<RideSample> = {}): RideSample {
  return {
    t,
    watts: 200,
    km: t / 1000 / 450, // ~8 m/s
    speedKmh: 28.8,
    velocityMps: 8,
    cadenceRpm: 88,
    gradePercent: 1,
    elevationM: t / 1000,
    position: { lat: 0, lon: t / 1_000_000 },
    ...over,
  };
}

describe('ActivityRecorder', () => {
  it('throttles samples to the configured interval', () => {
    const r = new ActivityRecorder(1000);
    r.record(s(0)); // first always recorded
    r.record(s(300)); // too soon
    r.record(s(1000)); // ok
    r.record(s(1500)); // too soon
    r.record(s(2000)); // ok
    expect(r.count).toBe(3);
  });

  it('builds an activity with a computed summary', () => {
    const r = new ActivityRecorder(1000);
    for (let t = 0; t <= 10_000; t += 1000) r.record(s(t, { watts: 200 }));
    const activity = r.build({
      userId: 'dev_x',
      title: 'Test ride',
      mode: 'free-ride',
      startedAt: new Date(0).toISOString(),
      routeCoords: [
        [0, 0],
        [0.01, 0],
      ],
      deviceIds: ['mock'],
      ftpWatts: 200,
    });
    expect(activity.id).toMatch(/^act_/);
    expect(activity.samples.length).toBe(11);
    expect(activity.summary.avgPowerW).toBe(200);
    expect(activity.ftpWatts).toBe(200);
    expect(activity.summary.durationMs).toBe(10_000);
    expect(activity.userId).toBe('dev_x');
  });

  it('reset clears samples', () => {
    const r = new ActivityRecorder();
    r.record(s(0));
    r.reset();
    expect(r.count).toBe(0);
    expect(r.hasData()).toBe(false);
  });

  it('caps samples to bound memory on long loop rides', () => {
    const r = new ActivityRecorder(1000, 5); // tiny cap for the test
    for (let t = 0; t <= 20_000; t += 1000) r.record(s(t));
    expect(r.count).toBe(5);
  });
});
