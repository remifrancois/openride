import type { RideSample } from '@/models/types';

export type Axis = 't' | 'km';
export const metrics = [
  { key: 'watts', label: 'Power', unit: 'W', precision: 0 },
  { key: 'heartRateBpm', label: 'Heart rate', unit: 'bpm', precision: 0 },
  { key: 'cadenceRpm', label: 'Cadence', unit: 'rpm', precision: 0 },
  { key: 'speedKmh', label: 'Speed', unit: 'km/h', precision: 1 },
  { key: 'elevationM', label: 'Elevation', unit: 'm', precision: 0 },
  { key: 'gradePercent', label: 'Grade', unit: '%', precision: 1 },
] as const;
export type Metric = typeof metrics[number];
export type Field = Metric['key'];
export type Interval = { start: number; end: number };

export function reading(sample: RideSample, key: Field) {
  const value = sample[key];
  if (value == null || !Number.isFinite(value) || (key === 'heartRateBpm' && value <= 0)) return undefined;
  return value;
}

/** Lower bound on the actual timestamps or distances, including stops. */
export function nearest(samples: RideSample[], axis: Axis, value: number) {
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][axis] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && value - samples[lo - 1][axis] < samples[lo][axis] - value ? lo - 1 : lo;
}

function interpolate(a: RideSample, b: RideSample, t: number): RideSample {
  const fraction = (t - a.t) / (b.t - a.t);
  const result = { ...a, t, km: a.km + (b.km - a.km) * fraction };
  for (const { key } of metrics) {
    const x = reading(a, key), y = reading(b, key);
    if (x != null && y != null) result[key] = x + (y - x) * fraction;
    else if (key === 'heartRateBpm' || key === 'cadenceRpm') result[key] = undefined;
  }
  return result;
}

export function clip(samples: RideSample[], interval: Interval | null) {
  if (!interval) return samples;
  const { start, end } = interval;
  const view: RideSample[] = [];
  for (const [i, s] of samples.entries()) {
    if (s.t < start) continue;
    if (!view.length && s.t > start && i) view.push(interpolate(samples[i - 1], s, start));
    if (s.t > end) {
      if (i && samples[i - 1].t < end) view.push(interpolate(samples[i - 1], s, end));
      break;
    }
    view.push(s);
  }
  return view;
}

/** Integrate in watt-ms. For each recorded endpoint the left edge may
 * fall between samples, especially at a pause or the end of the ride. */
export function powerBests(samples: RideSample[]) {
  const totals = new Float64Array(samples.length);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    totals[i] = totals[i - 1] + (b.t - a.t) * (a.watts + b.watts) / 2;
  }
  const results: (Interval & { seconds: number; watts: number })[] = [];
  for (const seconds of [5, 60, 300, 1200, 3600]) {
    const span = seconds * 1000;
    let left = 0, best = -Infinity, end = 0;
    for (let i = 1; i < samples.length; i++) {
      const start = samples[i].t - span;
      if (start < samples[0].t) continue;
      while (left + 1 < i && samples[left + 1].t <= start) left++;
      const a = samples[left], b = samples[left + 1];
      const dt = start - a.t;
      const atStart = a.watts + (b.watts - a.watts) * dt / (b.t - a.t);
      const watts = (totals[i] - totals[left] - dt * (a.watts + atStart) / 2) / span;
      if (watts > best) { best = watts; end = samples[i].t; }
    }
    if (Number.isFinite(best)) results.push({ start: end - span, end, seconds, watts: Math.round(best) });
  }
  return results;
}

// Bound SVG size by horizontal resolution. Keep both extremes within each
// column so a one-second surge remains visible on a multi-hour ride.
export function series(samples: RideSample[], key: Field, axis: Axis, ftp?: number) {
  const first = samples[0], last = samples[samples.length - 1];
  const span = last[axis] - first[axis] || 1;
  let min = Infinity, max = -Infinity, area = 0, measured = 0;
  let column = -1, low = 0, high = 0;
  const runs: number[][] = [];
  let run: number[] = [];
  const x = (i: number) => 1000 * (samples[i][axis] - first[axis]) / span;
  function push(i: number) { if (i !== run.at(-1)) run.push(i); }
  function flush() {
    if (column < 0) return;
    push(Math.min(low, high));
    push(Math.max(low, high));
  }
  function finish(end: number) {
    if (!run.length) return;
    flush();
    push(end);
    runs.push(run);
    column = -1;
    run = [];
  }
  for (let i = 0; i < samples.length; i++) {
    const value = reading(samples[i], key);
    if (value == null) { finish(i - 1); continue; }
    min = Math.min(min, value);
    max = Math.max(max, value);
    const bucket = Math.floor(x(i));
    if (!run.length) push(i);
    else {
      const dt = samples[i].t - samples[i - 1].t;
      area += dt * (samples[i - 1][key]! + value) / 2;
      measured += dt;
    }
    if (column !== bucket) { flush(); low = high = i; column = bucket; }
    if (value < samples[low][key]!) low = i;
    if (value > samples[high][key]!) high = i;
  }
  finish(samples.length - 1);
  if (!runs.length) return null;
  const mean = key === 'speedKmh' && last.t > first.t
    ? (last.km - first.km) * 3_600_000 / (last.t - first.t)
    : measured > 0 ? area / measured : undefined;
  const ref = key === 'watts' && ftp && ftp > 0 ? ftp : undefined;
  const base = key === 'watts' || key === 'speedKmh' ? 0 : min;
  const range = Math.max(1, Math.max(max, ref ?? max, mean ?? max) - base);
  const floor = Math.floor(base - (base === 0 ? 0 : range * 0.06));
  const ceiling = Math.ceil(base + range * 1.06);
  const y = (v: number) => 100 * (ceiling - v) / (ceiling - floor);
  let line = '', fill = '';
  for (const indices of runs) {
    const path = indices.map((i, j) => (j ? 'L' : 'M') + x(i).toFixed(2) + ',' + y(samples[i][key]!).toFixed(2)).join('');
    line += path + (indices.length === 1 ? 'h0.1' : '');
    fill += path + 'V100H' + x(indices[0]).toFixed(2) + 'Z';
  }
  return { mean, min, max, floor, ceiling, line, fill, y, ref };
}
