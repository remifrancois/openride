import { expect, it } from 'vitest';
import type { RideSample } from '@/models/types';
import { analyze, filterPlans } from './analysis';
import { BUILTIN_WORKOUTS, FTP20_ID, FTP20_START, RAMP_ID, ZONES } from './collection';
import { stepAt, targetWattsAt, validateWorkout, workoutTotalSec } from './model';
import { parseWorkout } from './import';
import { twentyMinuteEstimate } from './ramp';

const plans = BUILTIN_WORKOUTS.map(w => analyze(w, 250));
it('has 50 unique, executable plans with filters covering every duration and training zone', () => {
  expect(new Set(BUILTIN_WORKOUTS.map(w => w.id)).size).toBe(50);
  expect(new Set(BUILTIN_WORKOUTS.map(w => w.name)).size).toBe(50);
  expect(BUILTIN_WORKOUTS).toHaveLength(50);
  for (const w of BUILTIN_WORKOUTS) expect(validateWorkout(w).steps).toEqual(w.steps);
  expect(ZONES.map(z => filterPlans(plans, z, 0, 0).length)).toEqual([4, 8, 6, 7, 6, 5, 7, 5, 2]);
  expect([1, 2, 3, 4, 5].flatMap(d => filterPlans(plans, '', d, 0))).toHaveLength(50);
  expect(filterPlans(plans, 'FTP tests', 5, 0).map(p => p.workout.id)).toEqual([RAMP_ID]);
  expect(filterPlans(plans, 'Tempo', 1, 0).map(p => p.workout.name)).toEqual(['Tempo 2×8']);
});

it('calculates load at the current FTP and sorts unknown loads last in both directions', () => {
  const w = { id: 'one', name: 'Hour', steps: [{ target: { type: 'watts' as const, value: 250 }, durationSec: 3600 }] };
  expect(analyze(w, 250)).toMatchObject({ tss: 100, difficulty: 1 });
  expect(analyze(w, 500)).toMatchObject({ tss: 25, difficulty: .5 });
  expect(analyze({ ...w, steps: [{ target: null, durationSec: 60 }] }, 250).tss).toBeNull();
  for (const sort of [1, 2, 3, 4]) {
    const key = sort <= 2 ? 'difficulty' : 'tss';
    const result = filterPlans(plans, '', 0, sort);
    expect(result.slice(-2).every(p => p[key] == null)).toBe(true);
    const values = result.slice(0, -2).map(p => p[key]!);
    expect(values).toEqual([...values].sort((a, b) => sort % 2 ? a - b : b - a));
  }
});

it('leaves the measured 20 minutes in free ride and ignores warmup, cooldown, pauses and demo power', () => {
  const workout = BUILTIN_WORKOUTS.find(w => w.id === FTP20_ID)!;
  expect(stepAt(workout, FTP20_START - 1)?.step.target).not.toBeNull();
  expect(targetWattsAt(workout, FTP20_START, 250)).toBeNull();
  expect(targetWattsAt(workout, FTP20_START + 1199, 250)).toBeNull();
  expect(targetWattsAt(workout, FTP20_START + 1200, 250)).toBe(113);
  const samples = Array.from({ length: 2701 }, (_, i) => ({
    t: i * 1000 + (i > 1300 ? 90000 : 0), movingTimeMs: i * 1000,
    watts: i < 1200 || i >= 2400 ? 400 : i < 1800 ? 220 : 180,
  } as RideSample));
  expect(twentyMinuteEstimate({ samples, simulated: false })).toEqual({ ftp: 190, best: 200 });
  expect(twentyMinuteEstimate({ samples, simulated: true })).toBeUndefined();
  expect(twentyMinuteEstimate({ samples: samples.slice(0, 2400), simulated: false })).toBeUndefined();
  samples.splice(1500, 5);
  expect(twentyMinuteEstimate({ samples, simulated: false })).toBeUndefined();
});

const course = (units: string, rows: string) => '[COURSE HEADER]\r\nMINUTES ' + units +
  '\r\n[END COURSE HEADER]\r\n[COURSE DATA]\r\n' + rows + '\r\n[END COURSE DATA]';
it('reads ERG steps, MRC percentage ramps and instantaneous changes, preserving time', () => {
  const erg = parseWorkout(course('WATTS', '0 100\n0.5 100\n0.5 255\n1 255'), 'Pace.ERG');
  expect(erg.name).toBe('Pace');
  expect(targetWattsAt(erg, 29, 100)).toBe(100);
  expect(targetWattsAt(erg, 30, 200)).toBe(255);
  const mrc = parseWorkout(course('PERCENT', '0\t50\n1\t100\n1\t75\n1.55\t75'), 'Ride.mrc');
  expect(workoutTotalSec(mrc)).toBe(93);
  expect(mrc.steps).toHaveLength(3);
  expect(targetWattsAt(mrc, 0, 200)).toBe(125);
  expect(targetWattsAt(mrc, 31, 200)).toBe(175);
  expect(targetWattsAt(mrc, 60, 200)).toBe(150);
  expect(targetWattsAt(erg, 30, 200, 125)).toBe(319);
});

it('rejects invalid files, excessive power, unsafe expansions and conflicting units', () => {
  for (const rows of ['1 60\n2 60', '0 50\n3 50\n2 80', '0 -1\n2 50', '0 50\n2 301',
    '0 50\n2 NaN', '0 50\n500 60', '0 50\n400 60', '0 0\n0 0']) {
    expect(() => parseWorkout(course('PERCENT', rows), 'x.mrc')).toThrow();
  }
  expect(() => parseWorkout(course('WATTS', '0 90\n5 90'), 'x.mrc')).toThrow();
  expect(() => parseWorkout(course('WATTS', '0 1501\n5 100'), 'x.erg')).toThrow();
  expect(() => parseWorkout('[]', 'x.txt')).toThrow();
});
