import { afterEach, expect, it } from 'vitest';
import type { RideSample } from '@/models/types';
import { BUILTIN_WORKOUTS, RAMP_ID, targetWattsAt, workoutTotalSec } from './model';
import { useAlerts } from './alerts';
import { rampEstimate } from './ramp';

afterEach(() => localStorage.clear());

it('executes each built-in duration and interval count as advertised', () => {
  const plan = (id: string) => BUILTIN_WORKOUTS.find(w => w.id === id)!;
  for (const [id, seconds, count] of [
    ['builtin-sweetspot-3x10', 3600, 8], ['builtin-vo2-5x3', 2820, 12],
    ['builtin-hour', 3600, 3], ['builtin-recovery', 1800, 3],
  ] as const) {
    expect(workoutTotalSec(plan(id))).toBe(seconds);
    expect(plan(id).steps).toHaveLength(count);
  }
  expect(targetWattsAt(plan(RAMP_ID), 299, 200)).toBe(80);
  expect(targetWattsAt(plan(RAMP_ID), 300, 260)).toBe(100);
  expect(targetWattsAt(plan(RAMP_ID), 360, 260)).toBe(120);
});

it('calculates FTP from measured minute power only after the ramp warm-up', () => {
  const samples = Array.from({ length: 361 }, (_, i) => ({ t: i * 1000, watts: i < 300 ? 500 : 240 } as RideSample));
  expect(rampEstimate({ simulated: false, samples })).toEqual({ ftp: 180, best: 240 });
  expect(rampEstimate({ simulated: false, samples: samples.slice(1, -1) })).toBeUndefined();
  expect(rampEstimate({ simulated: true, samples })).toBeUndefined();
});

it('persists audio and heart rate preferences per rider', () => {
  const settings = useAlerts.getState;
  settings().update('one', { sound: true, countdown: false, limit: 171 });
  settings().load('two');
  expect(settings()).toMatchObject({ sound: false, countdown: true, limit: null });
  settings().load('one');
  expect(settings()).toMatchObject({ sound: true, countdown: false, limit: 171 });
});
