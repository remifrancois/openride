import { powerBests } from '@/activities/telemetry';
import type { Activity } from '@/models/types';
import { FTP20_START, FTP20_DURATION } from './collection';
import { RAMP_WARMUP_SEC } from './model';

/** Use recorded power after warmup. Never infer fitness from ERG set points or simulated watts. */
export function rampEstimate(activity: Pick<Activity, 'samples' | 'simulated'>) {
  if (activity.simulated !== false) return;
  const ramp = activity.samples.filter(s => (s.movingTimeMs ?? s.t) >= RAMP_WARMUP_SEC * 1000);
  const best = powerBests(ramp).find(r => r.seconds === 60);
  if (!best) return;
  const ftp = Math.round(best.watts * .75);
  if (ftp < 50 || ftp > 650) return;
  return { ftp, best: best.watts };
}

/** Time-weighted power over the test interval only, using the scheduler's moving clock. */
export function twentyMinuteEstimate(activity: Pick<Activity, 'samples' | 'simulated'>) {
  if (activity.simulated !== false) return;
  const start = FTP20_START * 1000;
  const length = FTP20_DURATION * 1000;
  const end = start + length;
  let time = 0, energy = 0;
  const samples = activity.samples;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const x = a.movingTimeMs ?? a.t, y = b.movingTimeMs ?? b.t;
    const overlap = Math.min(y, end) - Math.max(start, x);
    if (overlap <= 0) continue;
    if (y - x > 3000 || !Number.isFinite(a.watts) || a.watts < 0) return;
    energy += a.watts * overlap;
    time += overlap;
  }
  if (Math.abs(time - length) > 1) return;
  const average = energy / time;
  const ftp = Math.round(average * .95);
  if (!Number.isFinite(ftp) || ftp < 50 || ftp > 650) return;
  return { ftp, best: Math.round(average) };
}
