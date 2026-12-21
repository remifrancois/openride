/**
 * Activity statistics — derive an ActivitySummary from recorded samples.
 * Pure functions so they can be unit tested independently of recording/storage.
 */

import type { RideSample, ActivitySummary } from './types';

/** Reduce-based min/max — safe for very long arrays (avoids Math.max(...spread)). */
export function maxOf(values: number[]): number {
  let m = -Infinity;
  for (const v of values) if (v > m) m = v;
  return m === -Infinity ? 0 : m;
}
export function minOf(values: number[]): number {
  let m = Infinity;
  for (const v of values) if (v < m) m = v;
  return m === Infinity ? 0 : m;
}

/** Rolling 30 s average power, then the 4th-root-mean-4th-power → normalized power. */
export function normalizedPower(samplesW: number[], sampleHz = 1): number {
  if (samplesW.length === 0) return 0;
  const windowN = Math.max(1, Math.round(30 * sampleHz));
  const rolling: number[] = [];
  let sum = 0;
  const q: number[] = [];
  for (const w of samplesW) {
    q.push(w);
    sum += w;
    if (q.length > windowN) sum -= q.shift()!;
    rolling.push(sum / q.length);
  }
  const mean4 = rolling.reduce((acc, r) => acc + r ** 4, 0) / rolling.length;
  return Math.round(mean4 ** 0.25);
}

/** Elevation gain/loss with a small threshold to reject noise. */
export function elevationGainLoss(
  elevations: number[],
  thresholdM = 0.5,
): { gain: number; loss: number } {
  // Apply hysteresis at turning points. A gradual climb can have hundreds
  // of consecutive small increments, each below the noise threshold.
  let gain = 0;
  let loss = 0;
  let anchor = elevations[0];
  let extreme = anchor;
  let direction = 0;
  for (let i = 1; i < elevations.length; i++) {
    const z = elevations[i];
    if (!Number.isFinite(z)) continue;
    if (!direction && Math.abs(z - anchor) >= thresholdM) direction = Math.sign(z - anchor);
    if (!direction) continue;
    if ((z - extreme) * direction > 0) extreme = z;
    else if ((extreme - z) * direction >= thresholdM) {
      if (direction > 0) gain += extreme - anchor;
      else loss += anchor - extreme;
      anchor = extreme;
      extreme = z;
      direction *= -1;
    }
  }
  if (direction > 0) gain += extreme - anchor;
  if (direction < 0) loss += anchor - extreme;
  return { gain: Math.round(gain), loss: Math.round(loss) };
}

/** Coggan power-zone upper bounds as a fraction of FTP (Z1..Z6; Z7 is the rest). */
export const POWER_ZONE_BOUNDS = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5];
/** HR-zone upper bounds as a fraction of max HR (Z1..Z4; Z5 is the rest). */
export const HR_ZONE_BOUNDS = [0.6, 0.7, 0.8, 0.9];

function zoneIndex(ratio: number, bounds: number[]): number {
  for (let i = 0; i < bounds.length; i++) if (ratio < bounds[i]) return i;
  return bounds.length;
}

/** Seconds spent in each power zone (length = bounds+1). */
export function computePowerZones(samples: RideSample[], ftpWatts: number): number[] {
  const zones = new Array(POWER_ZONE_BOUNDS.length + 1).fill(0);
  if (!ftpWatts || ftpWatts <= 0) return zones;
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i].t - samples[i - 1].t) / 1000;
    zones[zoneIndex(samples[i].watts / ftpWatts, POWER_ZONE_BOUNDS)] += dt;
  }
  return zones.map((s) => Math.round(s));
}

/** Seconds spent in each HR zone (length = bounds+1). */
export function computeHrZones(samples: RideSample[], maxHrBpm: number): number[] {
  const zones = new Array(HR_ZONE_BOUNDS.length + 1).fill(0);
  if (!maxHrBpm || maxHrBpm <= 0) return zones;
  for (let i = 1; i < samples.length; i++) {
    const hr = samples[i].heartRateBpm;
    if (hr == null || hr <= 0) continue;
    const dt = (samples[i].t - samples[i - 1].t) / 1000;
    zones[zoneIndex(hr / maxHrBpm, HR_ZONE_BOUNDS)] += dt;
  }
  return zones.map((s) => Math.round(s));
}

/** Per-kilometre splits. */
export function computeSplits(samples: RideSample[]): import('./types').KmSplit[] {
  const splits: import('./types').KmSplit[] = [];
  if (samples.length < 2) return splits;
  let start = samples[0];
  let km = Math.floor(start.km) + 1;
  let work = 0;
  let elevations = [start.elevationM];

  function close(end: RideSample) {
    const timeMs = end.t - start.t;
    const distance = end.km - start.km;
    if (timeMs > 0 && distance > 0) {
      splits.push({
        km,
        timeMs,
        avgPowerW: Math.round(work / timeMs),
        avgSpeedKmh: Math.round(distance * 36_000_000 / timeMs) / 10,
        elevationGainM: elevationGainLoss(elevations).gain,
      });
    }
    start = end;
    elevations = [end.elevationM];
    work = 0;
    km++;
  }

  for (let i = 1; i < samples.length; i++) {
    let a = samples[i - 1];
    const b = samples[i];
    if (!Number.isFinite(b.km) || b.km < a.km || b.t <= a.t) continue;
    // Share the interpolated boundary between consecutive splits. Whole
    // seconds would otherwise disappear each time we crossed a kilometre.
    while (km <= b.km && b.km > a.km) {
      const f = (km - a.km) / (b.km - a.km);
      const boundary = {
        ...a, km, t: a.t + f * (b.t - a.t),
        watts: a.watts + f * (b.watts - a.watts),
        elevationM: a.elevationM + f * (b.elevationM - a.elevationM),
      };
      work += (boundary.t - a.t) * (a.watts + boundary.watts) / 2;
      elevations.push(boundary.elevationM);
      close(boundary);
      a = boundary;
    }
    work += (b.t - a.t) * (a.watts + b.watts) / 2;
    elevations.push(b.elevationM);
  }
  close(samples[samples.length - 1]);
  return splits;
}

export interface ComputeOptions {
  ftpWatts?: number;
  riderWeightKg?: number;
  maxHrBpm?: number;
}

export function computeSummary(samples: RideSample[], opts: ComputeOptions = {}): ActivitySummary {
  const { ftpWatts, riderWeightKg, maxHrBpm = 190 } = opts;
  if (samples.length === 0) {
    return {
      distanceKm: 0,
      durationMs: 0,
      movingTimeMs: 0,
      avgSpeedKmh: 0,
      maxSpeedKmh: 0,
      avgPowerW: 0,
      maxPowerW: 0,
      normalizedPowerW: 0,
      elevationGainM: 0,
      elevationLossM: 0,
      minElevationM: 0,
      maxElevationM: 0,
      avgGradePercent: 0,
      maxGradePercent: 0,
      energyKJ: 0,
      caloriesKcal: 0,
    };
  }

  const last = samples[samples.length - 1];
  const durationMs = last.t;
  const distanceKm = last.km;

  const powers = samples.map((s) => s.watts);
  const speeds = samples.map((s) => s.speedKmh);
  const grades = samples.map((s) => s.gradePercent);
  const cadences = samples.map((s) => s.cadenceRpm).filter((c): c is number => c != null && c > 0);
  const hrs = samples.map((s) => s.heartRateBpm).filter((h): h is number => h != null && h > 0);
  const elevations = samples.map((s) => s.elevationM);

  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const avg = (a: number[]) => (a.length ? sum(a) / a.length : 0);

  // Moving time: samples with speed above a small threshold.
  let movingTimeMs = 0;
  // Energy (W·s → kJ) + work above FTP.
  let energyJ = 0;
  let workAboveFtpJ = 0;
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i].t - samples[i - 1].t) / 1000;
    if ((samples[i].km - samples[i - 1].km) * 3600 > dt) movingTimeMs += samples[i].t - samples[i - 1].t;
    const p = (samples[i].watts + samples[i - 1].watts) / 2;
    energyJ += p * dt;
    if (ftpWatts && samples[i].watts > ftpWatts) workAboveFtpJ += (samples[i].watts - ftpWatts) * dt;
  }

  const np = normalizedPower(powers);
  movingTimeMs = last.movingTimeMs ?? movingTimeMs;
  const avgPowerW = durationMs > 0 ? Math.round(energyJ * 1000 / durationMs) : Math.round(avg(powers));
  const { gain, loss } = elevationGainLoss(elevations);
  const energyKJ = Math.round(energyJ / 1000);
  // Mechanical work ≈ dietary kcal for cycling (≈24% efficiency, 1/0.24/4.184 ≈ 0.996).
  const caloriesKcal = Math.round((energyJ / 1000 / 0.24 / 4.184) * 10) / 10;
  const avgHr = hrs.length ? avg(hrs) : 0;

  let tss: number | undefined;
  let intensityFactor: number | undefined;
  if (ftpWatts && ftpWatts > 0) {
    intensityFactor = np / ftpWatts;
    tss = Math.round((((durationMs / 1000) * np * intensityFactor) / (ftpWatts * 3600)) * 100);
  }

  return {
    distanceKm: Math.round(distanceKm * 1000) / 1000,
    durationMs,
    movingTimeMs,
    avgSpeedKmh: durationMs > 0 ? Math.round(distanceKm * 36_000_000 / durationMs) / 10 : 0,
    maxSpeedKmh: Math.round(maxOf(speeds) * 10) / 10,
    avgPowerW,
    maxPowerW: Math.round(maxOf(powers)),
    normalizedPowerW: np,
    avgCadenceRpm: cadences.length ? Math.round(avg(cadences)) : undefined,
    maxCadenceRpm: cadences.length ? Math.round(maxOf(cadences)) : undefined,
    avgHeartRateBpm: hrs.length ? Math.round(avgHr) : undefined,
    maxHeartRateBpm: hrs.length ? maxOf(hrs) : undefined,
    elevationGainM: gain,
    elevationLossM: loss,
    minElevationM: Math.round(minOf(elevations)),
    maxElevationM: Math.round(maxOf(elevations)),
    avgGradePercent: Math.round(avg(grades) * 10) / 10,
    maxGradePercent: Math.round(maxOf(grades) * 10) / 10,
    energyKJ,
    caloriesKcal,
    avgWattsPerKg: riderWeightKg ? Math.round((avgPowerW / riderWeightKg) * 100) / 100 : undefined,
    variabilityIndex: avgPowerW > 0 ? Math.round((np / avgPowerW) * 100) / 100 : undefined,
    efficiencyFactor: avgHr > 0 ? Math.round((np / avgHr) * 100) / 100 : undefined,
    workAboveFtpKJ: ftpWatts ? Math.round(workAboveFtpJ / 1000) : undefined,
    powerZonesSec: ftpWatts ? computePowerZones(samples, ftpWatts) : undefined,
    hrZonesSec: hrs.length ? computeHrZones(samples, maxHrBpm) : undefined,
    splits: computeSplits(samples),
    tss,
    intensityFactor: intensityFactor ? Math.round(intensityFactor * 100) / 100 : undefined,
  };
}
