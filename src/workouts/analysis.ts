import { normalizedPower } from '@/models/activity-stats';
import { workoutTotalSec, MAX_WATTS, type Workout, type WorkoutTarget } from './model';
import { RAMP_ID, isAssessment, type Zone } from './collection';

export function fraction(target: WorkoutTarget | null, ftp: number) {
  return !target ? 0 : target.type === 'watts' ? target.value / ftp : target.value;
}

export function zoneFor(value: number): Zone {
  return value <= .55 ? 'Recovery' : value <= .75 ? 'Endurance' : value < .88 ? 'Tempo'
    : value < .95 ? 'Sweet Spot' : value <= 1.05 ? 'Threshold' : value <= 1.2 ? 'VO2 Max' : 'Anaerobic';
}

export function colour(value: number) {
  return !value ? '#829999' : value <= .55 ? '#80badc' : value <= .75 ? '#5bcdaa'
    : value < .88 ? '#b1d85b' : value < .95 ? '#edcb4b' : value <= 1.05 ? '#ff9e50'
    : value <= 1.2 ? '#f26b64' : '#cf8de9';
}

/** Preview at the rider's current FTP, using the same normalized power as saved activities. */
export function analyze(workout: Workout, ftp: number) {
  const seconds = workoutTotalSec(workout);
  const known = !isAssessment(workout.id) && workout.steps.every(step => step.target);
  const power: number[] = [];
  let peak = 0;
  for (const step of workout.steps) {
    const watts = Math.min(MAX_WATTS, Math.round(fraction(step.target, ftp) * ftp));
    peak = Math.max(peak, watts);
    if (known) for (let i = 0; i < step.durationSec; i++) power.push(watts);
  }
  const difficulty = known ? normalizedPower(power) / ftp : null;
  const tss = difficulty == null ? null : Math.round(seconds / 36 * difficulty ** 2);
  return { workout, seconds, tss, difficulty, zone: workout.zone ?? (peak ? zoneFor(peak / ftp) : 'Free ride') };
}

export const durationOptions = ['Any duration', 'Up to 30 min', '31–45 min', '46–60 min', 'Over 60 min', 'Open ended'];
export const sortOptions = ['Recommended', 'Difficulty ↑', 'Difficulty ↓', 'TSS ↑', 'TSS ↓'];
export type Plan = ReturnType<typeof analyze>;

export function filterPlans(plans: Plan[], zone: string, duration: number, sort: number) {
  const filtered = plans.filter(p => {
    if (zone && (zone === 'Mine' ? !!p.workout.zone : p.zone !== zone)) return false;
    const open = p.workout.id === RAMP_ID;
    const group = open ? 5 : p.seconds <= 1800 ? 1 : p.seconds <= 2700 ? 2 : p.seconds <= 3600 ? 3 : 4;
    return !duration || duration === group;
  });
  if (!sort) return filtered;
  const key = sort <= 2 ? 'difficulty' : 'tss';
  return filtered.sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return (x - y) * (sort % 2 ? 1 : -1);
  });
}
