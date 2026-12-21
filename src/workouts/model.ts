/**
 * Structured workout model — a sequence of timed steps with power targets,
 * executed in ERG mode against the rider's FTP.
 *
 * Pure data + resolution functions (no store, no device) so the scheduler is
 * unit-testable. Targets are either absolute watts or a fraction of FTP.
 */

import type { Zone } from './collection';
export { BUILTIN_WORKOUTS, RAMP_ID, RAMP_WARMUP_SEC } from './collection';

export interface WorkoutTarget {
  type: 'watts' | 'ftp-fraction';
  /** Watts, or fraction of FTP (1.0 = 100%). */
  value: number;
}

export interface WorkoutStep {
  durationSec: number;
  /** null = free ride (no ERG target) — e.g. .zwo FreeRide blocks. */
  target: WorkoutTarget | null;
  label?: string;
}

export interface Workout {
  id: string;
  name: string;
  description?: string;
  zone?: Zone;
  steps: WorkoutStep[];
}

/** Safety clamps for untrusted workout files. */
export const MAX_STEPS = 500;
export const MAX_STEP_SEC = 7200;
export const MAX_TOTAL_SEC = 8 * 3600;
export const MAX_FTP_FRACTION = 3;
export const MAX_WATTS = 1500;

export function workoutTotalSec(w: Workout): number {
  return w.steps.reduce((s, st) => s + st.durationSec, 0);
}

export interface ResolvedStep {
  index: number;
  step: WorkoutStep;
  stepElapsedSec: number;
  stepRemainingSec: number;
}

/** The step active at `tSec` into the workout, or null when past the end. */
export function stepAt(w: Workout, tSec: number): ResolvedStep | null {
  if (tSec < 0) tSec = 0;
  let acc = 0;
  for (let i = 0; i < w.steps.length; i++) {
    const step = w.steps[i];
    if (tSec < acc + step.durationSec) {
      return {
        index: i,
        step,
        stepElapsedSec: tSec - acc,
        stepRemainingSec: acc + step.durationSec - tSec,
      };
    }
    acc += step.durationSec;
  }
  return null;
}

/** ERG target (W) at `tSec`, given the rider's FTP. Null = no target. */
export function targetWattsAt(w: Workout, tSec: number, ftpWatts: number, intensity = 100): number | null {
  const r = stepAt(w, tSec);
  if (!r || !r.step.target) return null;
  const t = r.step.target;
  const watts = t.type === 'watts' ? t.value : t.value * ftpWatts;
  return Math.round(Math.max(0, Math.min(MAX_WATTS, watts * intensity / 100)));
}

/** Validate + clamp a workout built from untrusted input. Throws on garbage. */
export function validateWorkout(w: Workout): Workout {
  if (typeof w.name !== 'string' || !w.name.trim()) throw new Error('Workout has no name');
  if (!Array.isArray(w.steps) || w.steps.length === 0) throw new Error('Workout has no steps');
  if (w.steps.length > MAX_STEPS) throw new Error(`Too many steps (max ${MAX_STEPS})`);
  let total = 0;
  const steps = w.steps.map((s, i) => {
    const durationSec = Math.round(Number(s.durationSec));
    if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > MAX_STEP_SEC) {
      throw new Error(`Step ${i + 1}: invalid duration`);
    }
    total += durationSec;
    let target: WorkoutTarget | null = null;
    if (s.target) {
      const value = Number(s.target.value);
      if (!Number.isFinite(value) || value < 0) throw new Error(`Step ${i + 1}: invalid target`);
      if (s.target.type === 'ftp-fraction') {
        target = { type: 'ftp-fraction', value: Math.min(MAX_FTP_FRACTION, value) };
      } else if (s.target.type === 'watts') {
        target = { type: 'watts', value: Math.min(MAX_WATTS, value) };
      } else throw new Error('Invalid workout settings.');
    }
    return { durationSec, target, label: typeof s.label === 'string' ? s.label.slice(0, 60) : undefined };
  });
  if (total > MAX_TOTAL_SEC) throw new Error('Workout exceeds 8 hours');
  return { id: w.id, name: w.name.trim().slice(0, 80), description: typeof w.description === 'string' ? w.description.slice(0, 400) : undefined, steps };
}
