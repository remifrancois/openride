/**
 * Shared math utilities for the Ride Engine.
 */

import type { GeoPoint } from './types';

export const EARTH_RADIUS_M = 6_371_000;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Great-circle distance between two points (m), haversine formula. */
export function haversine(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Exponential moving average with a time constant `tauMs`.
 * alpha = dt / (tau + dt) — frame-rate independent.
 */
export class Ema {
  private value: number | null = null;
  private lastT: number | null = null;

  constructor(private readonly tauMs: number) {}

  push(sample: number, now: number): number {
    if (this.value === null || this.lastT === null) {
      this.value = sample;
      this.lastT = now;
      return sample;
    }
    const dt = Math.max(0, now - this.lastT);
    const alpha = this.tauMs <= 0 ? 1 : dt / (this.tauMs + dt);
    this.value = alpha * sample + (1 - alpha) * this.value;
    this.lastT = now;
    return this.value;
  }

  get current(): number {
    return this.value ?? 0;
  }

  reset(): void {
    this.value = null;
    this.lastT = null;
  }
}

/**
 * Throttles SIM commands to the trainer (spec §7): emit at a regular cadence
 * (~1 Hz, which doubles as the heartbeat that counters firmware neutral-reset),
 * plus an early emit when the grade changes by more than `gradeDeltaPercent`
 * (debounced by `earlyGapMs` so rapid changes don't saturate the BLE link).
 */
export class SimThrottle {
  private lastEmitT = -Infinity;
  private lastGrade = NaN;

  constructor(
    private readonly minIntervalMs = 1000,
    private readonly gradeDeltaPercent = 0.3,
    private readonly earlyGapMs = 250,
  ) {}

  due(now: number, grade: number): boolean {
    const sinceEmit = now - this.lastEmitT;

    // Regular cadence + heartbeat.
    if (sinceEmit >= this.minIntervalMs) return this.mark(now, grade);

    // Early emit on a significant grade change.
    const gradeChanged = Number.isNaN(this.lastGrade)
      ? false
      : Math.abs(grade - this.lastGrade) >= this.gradeDeltaPercent;
    if (gradeChanged && sinceEmit >= this.earlyGapMs) return this.mark(now, grade);

    return false;
  }

  private mark(now: number, grade: number): boolean {
    this.lastEmitT = now;
    this.lastGrade = grade;
    return true;
  }

  reset(): void {
    this.lastEmitT = -Infinity;
    this.lastGrade = NaN;
  }
}

/** Simple sliding-window moving average over a fixed sample count. */
export function movingAverage(values: number[], windowSize: number): number[] {
  const n = values.length;
  if (n === 0 || windowSize <= 1) return values.slice();
  const half = Math.floor(windowSize / 2);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - half; j <= i + half; j++) {
      if (j >= 0 && j < n) {
        sum += values[j];
        count++;
      }
    }
    out[i] = sum / count;
  }
  return out;
}
