/** Workout model + .zwo importer tests (untrusted-input clamps included). */
import { describe, it, expect } from 'vitest';
import { stepAt, targetWattsAt, validateWorkout, workoutTotalSec, BUILTIN_WORKOUTS, MAX_WATTS } from './model';
import { parseZwo } from './zwo';

const simple = validateWorkout({
  id: 'w1',
  name: 'Test',
  steps: [
    { durationSec: 60, target: { type: 'ftp-fraction', value: 0.5 } },
    { durationSec: 120, target: { type: 'watts', value: 250 } },
    { durationSec: 30, target: null },
  ],
});

describe('workout model', () => {
  it('resolves the active step and remaining time', () => {
    expect(stepAt(simple, 0)?.index).toBe(0);
    expect(stepAt(simple, 59.9)?.index).toBe(0);
    const s2 = stepAt(simple, 60)!;
    expect(s2.index).toBe(1);
    expect(s2.stepRemainingSec).toBeCloseTo(120, 5);
    expect(stepAt(simple, 209)?.index).toBe(2);
    expect(stepAt(simple, 210)).toBeNull(); // past the end
  });

  it('computes targets from FTP fractions, absolute watts, and free ride', () => {
    expect(targetWattsAt(simple, 30, 200)).toBe(100); // 0.5 × 200
    expect(targetWattsAt(simple, 100, 200)).toBe(250); // absolute
    expect(targetWattsAt(simple, 205, 200)).toBeNull(); // free ride
  });

  it('clamps hostile values', () => {
    const w = validateWorkout({
      id: 'x',
      name: 'Hostile',
      steps: [{ durationSec: 60, target: { type: 'watts', value: 99999 } }],
    });
    expect(targetWattsAt(w, 10, 200)).toBe(MAX_WATTS);
    expect(() =>
      validateWorkout({ id: 'x', name: 'Bad', steps: [{ durationSec: -5, target: null }] }),
    ).toThrow();
    expect(() => validateWorkout({ id: 'x', name: 'Empty', steps: [] })).toThrow();
  });

  it('built-in workouts validate', () => {
    for (const w of BUILTIN_WORKOUTS) {
      expect(() => validateWorkout(w)).not.toThrow();
      expect(workoutTotalSec(w)).toBeGreaterThan(600);
    }
  });
});

describe('.zwo importer', () => {
  const ZWO = `<?xml version="1.0"?>
<workout_file>
  <name>Sweet Spot Test</name>
  <description>desc</description>
  <workout>
    <Warmup Duration="300" PowerLow="0.4" PowerHigh="0.7"/>
    <SteadyState Duration="600" Power="0.9"/>
    <IntervalsT Repeat="3" OnDuration="60" OffDuration="60" OnPower="1.2" OffPower="0.5"/>
    <FreeRide Duration="120"/>
    <Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/>
  </workout>
</workout_file>`;

  it('parses blocks, ramps and intervals', () => {
    const w = parseZwo(ZWO);
    expect(w.name).toBe('Sweet Spot Test');
    // warmup subdivided (300s / 30s = 10) + 1 steady + 3×2 intervals + 1 free + cooldown 10
    expect(w.steps.length).toBe(10 + 1 + 6 + 1 + 10);
    expect(workoutTotalSec(w)).toBe(300 + 600 + 360 + 120 + 300);
    // Ramp rises across the warmup slices.
    const first = w.steps[0].target!;
    const last = w.steps[9].target!;
    expect(first.value).toBeLessThan(last.value);
    // Free ride has no target.
    expect(w.steps[17].target).toBeNull();
  });

  it('rejects non-zwo XML and garbage', () => {
    expect(() => parseZwo('<html></html>')).toThrow(/workout_file/);
    expect(() => parseZwo('not xml at all <<<')).toThrow();
    expect(() =>
      parseZwo('<workout_file><name>x</name><workout><SteadyState Duration="oops" Power="1"/></workout></workout_file>'),
    ).toThrow(/Duration/);
  });

  it('ignores unknown elements instead of failing', () => {
    const w = parseZwo(
      '<workout_file><name>x</name><workout><textevent/><SteadyState Duration="60" Power="1"/></workout></workout_file>',
    );
    expect(w.steps.length).toBe(1);
  });
});

it('preserves odd ramp durations and rejects unsafe expansions before allocation', () => {
  const ramp = (duration: string, value: string) =>
    '<workout_file><workout><Ramp Duration="' + duration + '" PowerLow="0.5" PowerHigh="' + value + '"/></workout></workout_file>';
  expect(workoutTotalSec(parseZwo(ramp('103', '1.1')))).toBe(103);
  expect(() => parseZwo(ramp('1e100', '2'))).toThrow();
  expect(() => parseZwo(ramp('30', '900'))).toThrow();
  expect(() => parseZwo(ramp('30', 'oops'))).toThrow();
});
