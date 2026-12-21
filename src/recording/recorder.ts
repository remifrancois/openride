/**
 * ActivityRecorder — captures ride telemetry into RideSamples at a fixed rate
 * (default 1 Hz) and builds a persistable Activity with a computed summary.
 *
 * It records everything the spec asks to register during a session: watts, km,
 * speed, velocity, cadence, HR (if present), grade, elevation and position.
 */

import type { Activity, ActivityContext, RideSample, RideMode } from '@/models/types';
import { computeSummary } from '@/models/activity-stats';
import { generateId } from '@/models/repository';

export interface ActivityMeta extends ActivityContext {
  id?: string;
  endedAt?: string;
  userId: string;
  title: string;
  mode: RideMode;
  startedAt: string;
  routeCoords: Array<[number, number]>;
  routeId?: string;
  routeName?: string;
  location?: string;
  deviceIds: string[];
  ftpWatts?: number;
  riderWeightKg?: number;
  maxHrBpm?: number;
}

export class ActivityRecorder {
  private samples: RideSample[] = [];
  private lastT = -Infinity;

  /** Safety cap (~12 h at 1 Hz) so infinite loop rides can't exhaust memory. */
  constructor(
    private readonly intervalMs = 1000,
    private readonly maxSamples = 43_200,
  ) {}

  reset(): void {
    this.samples = [];
    this.lastT = -Infinity;
  }

  /** Record a sample, throttled to the configured interval by `t` (ms since start). */
  record(sample: RideSample, terminal = false): boolean {
    if (!Number.isFinite(sample.t) || sample.t < 0 || sample.t < this.lastT) return false;
    if (this.samples.length && (sample.t === this.lastT || this.samples.length >= this.maxSamples)) {
      if (!terminal) return false;
      this.samples[this.samples.length - 1] = { ...sample };
      this.lastT = sample.t;
      return true;
    }
    if (terminal || this.samples.length === 0 || sample.t - this.lastT >= this.intervalMs) {
      this.samples.push({ ...sample });
      this.lastT = sample.t;
      return true;
    }
    return false;
  }

  get full(): boolean {
    return this.samples.length >= this.maxSamples;
  }

  get count(): number {
    return this.samples.length;
  }

  getSamples(): RideSample[] {
    return this.samples;
  }

  hasData(): boolean {
    return this.samples.length > 1;
  }

  build(meta: ActivityMeta): Activity {
    const summary = computeSummary(this.samples, {
      ftpWatts: meta.ftpWatts,
      riderWeightKg: meta.riderWeightKg,
      maxHrBpm: meta.maxHrBpm,
    });
    return {
      id: meta.id ?? generateId('act'),
      userId: meta.userId,
      ftpWatts: meta.ftpWatts,
      title: meta.title,
      mode: meta.mode,
      startedAt: meta.startedAt,
      endedAt: meta.endedAt ?? new Date().toISOString(),
      simulated: meta.simulated,
      completed: meta.completed,
      laps: meta.laps,
      firstLapMs: meta.firstLapMs,
      routeDistanceM: meta.routeDistanceM,
      terrain: meta.terrain,
      workoutName: meta.workoutName,
      raceResult: meta.raceResult,
      summary,
      samples: this.samples.slice(),
      routeCoords: meta.routeCoords,
      routeId: meta.routeId,
      routeName: meta.routeName,
      location: meta.location,
      deviceIds: [...meta.deviceIds],
    };
  }
}
