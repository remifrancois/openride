/**
 * Power source arbitration (ride-engine-spec.md §6).
 *
 * Multiple sources may be present simultaneously (trainer FTMS + pedal power
 * meter). The policy is deterministic and configurable:
 *   1. Configurable priority (default: power-meter over trainer).
 *   2. Staleness: samples older than STALE_MS are ignored → fall through.
 *   3. Final fallback: no valid source → 0 W (avatar coasts, never freezes).
 *   4. Smoothing: ~1 s EMA into the physics to avoid acceleration jitter.
 */

import type {
  PowerArbiter,
  PowerSource,
  PowerSourceKind,
  PowerSample,
} from './types';
import { Ema } from './math';
import type { TrainerDevice, TrainerTelemetry, Unsubscribe } from '@/trainer/types';

export const STALE_MS = 3000;

export interface ArbiterOptions {
  priority?: PowerSourceKind[];
  staleMs?: number;
  /** EMA time constant for physics power (ms). */
  smoothingTauMs?: number;
}

export class PriorityPowerArbiter implements PowerArbiter {
  private srcs: PowerSource[] = [];
  private readonly priority: PowerSourceKind[];
  private readonly staleMs: number;
  private readonly ema: Ema;

  constructor(opts: ArbiterOptions = {}) {
    this.priority = opts.priority ?? ['power-meter', 'trainer'];
    this.staleMs = opts.staleMs ?? STALE_MS;
    this.ema = new Ema(opts.smoothingTauMs ?? 1000);
  }

  register(src: PowerSource): void {
    this.unregister(src.id);
    this.srcs.push(src);
  }

  unregister(id: string): void {
    this.srcs = this.srcs.filter((s) => s.id !== id);
  }

  /** The fresh, highest-priority sample at `now`, or null. */
  private pick(now: number): { source: PowerSource; sample: PowerSample } | null {
    for (const kind of this.priority) {
      const candidates = this.srcs.filter((s) => s.kind === kind);
      for (const src of candidates) {
        const s = src.latest();
        if (s && Number.isFinite(s.watts) && s.watts <= 5000 && s.watts >= 0 &&
          s.timestamp <= now && now - s.timestamp <= this.staleMs) {
          return { source: src, sample: s };
        }
      }
    }
    return null;
  }

  currentW(now: number): number {
    const picked = this.pick(now);
    if (!picked) {
      this.ema.reset();
      return 0;
    }
    return this.ema.push(picked.sample.watts, now);
  }

  activeSourceId(now: number): string | null {
    return this.pick(now)?.source.id ?? null;
  }

  /** Instantaneous (unsmoothed) power for display, or 0. */
  rawW(now: number): number {
    const picked = this.pick(now);
    return picked ? Math.max(0, picked.sample.watts) : 0;
  }

  reset(): void {
    this.ema.reset();
  }
}

/**
 * Adapts a TrainerDevice's telemetry stream into a PowerSource for the arbiter.
 * Subscribes on construction; call `dispose()` to unsubscribe.
 */
export class TrainerPowerSource implements PowerSource {
  readonly kind: PowerSourceKind = 'trainer';
  readonly id: string;
  private last: PowerSample | null = null;
  private lastCadence: number | undefined;
  private cadenceAtMs = -Infinity;
  private lastHr: number | undefined;
  private hrAtMs = -Infinity;
  private unsub: Unsubscribe;

  constructor(device: TrainerDevice) {
    this.id = device.id;
    this.unsub = device.onTelemetry((t: TrainerTelemetry) => {
      if (t.power !== undefined) {
        this.last = { watts: t.power, timestamp: t.timestamp };
      }
      if (t.cadence !== undefined && t.cadence >= 0 && t.cadence <= 250) {
        this.lastCadence = t.cadence;
        this.cadenceAtMs = t.timestamp;
      }
      if (t.heartRateBpm !== undefined && t.heartRateBpm > 0 && t.heartRateBpm <= 250) {
        this.lastHr = t.heartRateBpm;
        this.hrAtMs = t.timestamp;
      }
    });
  }

  latest(): PowerSample | null {
    return this.last;
  }

  get cadenceRpm(): number | undefined {
    return this.lastCadence;
  }

  freshCadence(now: number): number | undefined {
    return now - this.cadenceAtMs <= STALE_MS ? this.lastCadence : undefined;
  }

  freshHeartRate(now: number): number | undefined {
    return now - this.hrAtMs <= STALE_MS ? this.lastHr : undefined;
  }

  clear(): void {
    this.last = null;
    this.lastCadence = this.lastHr = undefined;
    this.cadenceAtMs = this.hrAtMs = -Infinity;
  }

  dispose(): void {
    this.clear();
    this.unsub();
  }
}

/**
 * A simple manually-fed power source (external pedal CPS meter, replay, tests).
 */
export class ManualPowerSource implements PowerSource {
  private last: PowerSample | null = null;
  constructor(
    readonly id: string,
    readonly kind: PowerSourceKind = 'power-meter',
  ) {}

  clear(): void { this.last = null; }

  push(watts: number, timestamp: number): void {
    this.last = { watts, timestamp };
  }

  latest(): PowerSample | null {
    return this.last;
  }
}
