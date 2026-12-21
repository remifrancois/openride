/**
 * RideEngine — ride loop + state machine (ride-engine-spec.md §7–§8).
 *
 * Fixed physics step (10 Hz recommended, driven by the host). Rendering is
 * decoupled and interpolates between states. SIM commands to the trainer are
 * throttled to ~1 Hz (or on grade change > 0.3%), with a periodic heartbeat.
 *
 * The engine uses an injectable clock so replays/tests are deterministic.
 */

import type {
  RideEngine,
  RideState,
  RiderProfile,
  Route,
  PowerArbiter,
  Unsubscribe,
} from './types';
import { DEFAULT_RIDER } from './types';
import type { SimulationParams } from '@/trainer/types';
import { integrateMotion, airDensityAt, RHO, type MotionState } from '@/physics/physics';
import { Ema, SimThrottle } from './math';

/** Hard ceiling on one physics step — protects against timer stalls/resume jumps. */
export const MAX_TICK_DT_MS = 500;
/** Below this speed the rider counts as stopped (m/s). */
export const MOVING_SPEED_MPS = 0.3;
/** Auto-pause engages below this power (W) at standstill… */
export const AUTO_PAUSE_POWER_W = 10;
/** …after this long (ms), and disengages the moment power returns. */
export const AUTO_PAUSE_AFTER_MS = 2000;

export interface RideEngineOptions {
  /** Clock in ms. Defaults to performance.now()/Date.now(). */
  now?: () => number;
  /** Temporal grade smoothing time constant (ms), spec §5.4. */
  gradeTauMs?: number;
  /** SIM throttle: minimum interval (ms). */
  simMinIntervalMs?: number;
  /** SIM throttle: grade change (%) that forces an early emit. */
  simGradeDeltaPercent?: number;
  /** SIM throttle: minimum gap (ms) before an early (grade-change) emit. */
  simEarlyGapMs?: number;
  /** Optional cadence provider (rpm) — usually the trainer telemetry. */
  cadenceProvider?: () => number | undefined;
  /** Optional heart-rate provider (bpm) — usually a paired HR strap. */
  heartRateProvider?: () => number | undefined;
  /**
   * Optional drafting provider: returns the current CdA multiplier (1 = no
   * draft). Wired by the race store when riding in a field.
   */
  draftFactorProvider?: () => number;
  /** Auto-pause at standstill (default true). */
  autoPause?: boolean;
}

function defaultNow(): number {
  // Must share the epoch of telemetry timestamps (Date.now()) so the power
  // arbiter's staleness check works at runtime.
  return Date.now();
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

export class RideEngineImpl implements RideEngine {
  private route: Route | null = null;
  private singleLap = false;

  setSingleLap(enabled: boolean) { this.singleLap = enabled; }
  private rider: RiderProfile = { ...DEFAULT_RIDER };
  private arbiter: PowerArbiter | null = null;

  private motion: MotionState = { v: 0, distanceM: 0 };
  private state: RideState;

  private readonly now: () => number;
  private readonly gradeEma: Ema;
  private readonly simThrottle: SimThrottle;
  private cadenceProvider?: () => number | undefined;
  private heartRateProvider?: () => number | undefined;
  private draftFactorProvider?: () => number;
  private readonly autoPause: boolean;

  /** Wall-clock ms at which the standstill began (0 = moving). */
  private stillSinceMs = 0;
  /** Energy over moving time, for the running average power. */
  private movingEnergyJ = 0;
  /** Air density at the current elevation (also feeds the SIM cw). */
  private rhoNow = RHO;

  private stateCbs = new Set<(s: RideState) => void>();
  private simCbs = new Set<(p: SimulationParams) => void>();

  constructor(opts: RideEngineOptions = {}) {
    this.now = opts.now ?? defaultNow;
    this.gradeEma = new Ema(opts.gradeTauMs ?? 1000);
    this.simThrottle = new SimThrottle(
      opts.simMinIntervalMs ?? 1000,
      opts.simGradeDeltaPercent ?? 0.3,
      opts.simEarlyGapMs ?? 250,
    );
    this.cadenceProvider = opts.cadenceProvider;
    this.heartRateProvider = opts.heartRateProvider;
    this.draftFactorProvider = opts.draftFactorProvider;
    this.autoPause = opts.autoPause ?? true;
    this.state = {
      status: 'idle',
      elapsedMs: 0,
      movingTimeMs: 0,
      autoPaused: false,
      distanceM: 0,
      position: { lat: 0, lon: 0 },
      speedKmh: 0,
      gradePercent: 0,
      powerW: 0,
      avgPowerW: 0,
      cadenceRpm: undefined,
      laps: 0,
    };
  }

  loadRoute(r: Route): void {
    if (!Number.isFinite(r.totalDistanceM) || r.totalDistanceM <= 0) {
      throw new Error('A ride needs a route with a positive length.');
    }
    this.route = r;
    this.reset();
  }

  setDraftFactorProvider(fn: (() => number) | undefined): void {
    this.draftFactorProvider = fn;
  }

  setRider(p: RiderProfile): void {
    this.rider = { ...p };
  }

  attachPowerArbiter(a: PowerArbiter): void {
    this.arbiter = a;
  }

  setCadenceProvider(fn: () => number | undefined): void {
    this.cadenceProvider = fn;
  }

  setHeartRateProvider(fn: () => number | undefined): void {
    this.heartRateProvider = fn;
  }

  onSimulation(cb: (p: SimulationParams) => void): Unsubscribe {
    this.simCbs.add(cb);
    return () => this.simCbs.delete(cb);
  }

  onState(cb: (s: RideState) => void): Unsubscribe {
    this.stateCbs.add(cb);
    return () => this.stateCbs.delete(cb);
  }

  getState(): RideState {
    return this.state;
  }

  start(): void {
    if (!this.route) throw new Error('No route loaded');
    if (this.state.status === 'paused') return this.resume();
    if (this.state.status !== 'idle') return;
    this.arbiter?.reset?.();
    this.state = {
      ...this.state, status: 'riding',
      powerW: this.arbiter?.currentW(this.now()) ?? 0,
      cadenceRpm: this.cadenceProvider?.(),
      heartRateBpm: this.heartRateProvider?.(),
    };
    this.publish();
  }

  pause(): void {
    if (this.state.status !== 'riding') return;
    this.state = { ...this.state, status: 'paused' };
    this.pushNeutral();
    this.publish();
  }

  resume(): void {
    if (this.state.status !== 'paused') return;
    this.stillSinceMs = 0;
    this.arbiter?.reset?.();
    this.state = {
      ...this.state, status: 'riding', autoPaused: false,
      powerW: this.arbiter?.currentW(this.now()) ?? 0,
      cadenceRpm: this.cadenceProvider?.(),
      heartRateBpm: this.heartRateProvider?.(),
    };
    this.simThrottle.reset();
    this.publish();
  }

  reset(): void {
    if (this.state.status === 'riding') this.pushNeutral();
    this.arbiter?.reset?.();
    this.motion = { v: 0, distanceM: 0 };
    this.gradeEma.reset();
    this.simThrottle.reset();
    this.stillSinceMs = 0;
    this.movingEnergyJ = 0;
    this.rhoNow = RHO;
    this.state = {
      status: 'idle',
      elapsedMs: 0,
      movingTimeMs: 0,
      autoPaused: false,
      distanceM: 0,
      position: this.route ? this.route.positionAt(0) : { lat: 0, lon: 0 },
      speedKmh: 0,
      gradePercent: this.route ? this.route.gradeAt(0) : 0,
      powerW: 0,
      avgPowerW: 0,
      cadenceRpm: undefined,
      laps: 0,
    };
    this.publish();
  }

  tick(dtMs: number): RideState {
    if (this.state.status !== 'riding' || !this.route) return this.state;

    if (!Number.isFinite(dtMs) || dtMs <= 0) return this.state;
    const now = this.now();
    // Clamp the step: a stalled timer (system sleep, throttled worker) must
    // never integrate a giant jump — the ride just loses the stalled time.
    const dtClamped = Math.max(0, Math.min(dtMs, MAX_TICK_DT_MS));
    const dtSec = dtClamped / 1000;

    const inputW = this.arbiter?.currentW(now) ?? 0;
    const powerW = Number.isFinite(inputW) ? Math.min(5000, Math.max(0, inputW)) : 0;

    // ---- auto-pause: standstill with no power freezes the clock -----------
    if (this.autoPause) {
      const stopped = this.motion.v < MOVING_SPEED_MPS && powerW < AUTO_PAUSE_POWER_W;
      if (stopped) {
        if (this.stillSinceMs === 0) this.stillSinceMs = now;
      } else {
        this.stillSinceMs = 0;
      }
      const shouldAutoPause = stopped && now - this.stillSinceMs >= AUTO_PAUSE_AFTER_MS;
      if (shouldAutoPause) {
        if (!this.state.autoPaused) {
          this.motion.v = 0;
          this.state = { ...this.state, autoPaused: true, powerW: 0, speedKmh: 0, cadenceRpm: 0 };
          this.pushNeutral();
          this.publish();
        }
        return this.state; // clock frozen — no physics, no time accrual
      }
      if (this.state.autoPaused) {
        // Power came back: resume transparently.
        this.state = { ...this.state, autoPaused: false };
        this.simThrottle.reset();
      }
    }

    const rawGrade = this.route.gradeAt(this.motion.distanceM);
    const gradeSmoothed = this.gradeEma.push(rawGrade, now);

    // Altitude-adjusted air density (thinner air on high cols → more speed).
    const elevation = this.route.elevationAt?.(this.motion.distanceM) ?? 0;
    this.rhoNow = airDensityAt(elevation);

    const draft = this.draftFactorProvider ? this.draftFactorProvider() : 1;

    const beforeM = this.motion.distanceM;
    this.motion = integrateMotion(
      this.motion,
      { powerW, gradePercent: gradeSmoothed, rho: this.rhoNow, cdAFactor: draft },
      this.rider,
      dtSec,
    );

    let laps = this.state.laps;
    const lengthM = this.route.totalDistanceM;
    const finished = this.singleLap
      ? this.motion.distanceM >= lengthM
      : this.route.finished(this.motion.distanceM);
    let usedMs = dtClamped;
    if (!finished && this.route.loop && this.motion.distanceM >= lengthM) {
      laps += Math.floor(this.motion.distanceM / lengthM);
      this.motion.distanceM %= lengthM;
    } else if (finished) {
      // Only charge the fraction of this tick needed to cross the line.
      const travelledM = this.motion.distanceM - beforeM;
      usedMs *= travelledM > 0 ? clamp01((lengthM - beforeM) / travelledM) : 1;
      this.motion.distanceM = lengthM;
    }

    const elapsedMs = this.state.elapsedMs + usedMs;
    const moving = this.motion.v >= MOVING_SPEED_MPS;
    const movingTimeMs = this.state.movingTimeMs + (moving ? usedMs : 0);
    if (moving) this.movingEnergyJ += powerW * usedMs / 1000;
    const avgPowerW = movingTimeMs > 0 ? this.movingEnergyJ / (movingTimeMs / 1000) : 0;

    // Throttled SIM command to the trainer.
    if (!finished && this.simThrottle.due(now, gradeSmoothed)) {
      this.emitSimulation(gradeSmoothed);
    }

    this.state = {
      status: finished ? 'finished' : 'riding',
      elapsedMs,
      movingTimeMs,
      autoPaused: false,
      distanceM: this.motion.distanceM,
      position: this.route.positionAt(this.motion.distanceM),
      speedKmh: finished ? 0 : this.motion.v * 3.6,
      gradePercent: gradeSmoothed,
      powerW,
      avgPowerW,
      cadenceRpm: this.cadenceProvider?.(),
      heartRateBpm: this.heartRateProvider?.(),
      laps,
    };
    if (finished) this.pushNeutral();
    this.publish();
    return this.state;
  }

  private emitSimulation(gradePercent: number): void {
    // Trainer difficulty scales only the felt grade (SIM command), never the
    // avatar physics — same power → same speed at any difficulty setting.
    const difficulty = clamp01(this.rider.trainerDifficultyPercent / 100);
    const p: SimulationParams = {
      gradePercent: gradePercent * difficulty,
      crr: this.rider.crr,
      cw: this.rider.cdA * this.rhoNow, // altitude-adjusted air density
      windSpeedMps: 0,
      riderWeightKg: this.rider.riderWeightKg,
      bikeWeightKg: this.rider.bikeWeightKg,
    };
    this.simCbs.forEach((cb) => cb(p));
  }

  /** Push grade 0 to the trainer (pause / finish) and reset the throttle. */
  private pushNeutral(): void {
    this.simThrottle.reset();
    this.emitSimulation(0);
  }

  private publish(): void {
    const snapshot = this.state;
    this.stateCbs.forEach((cb) => cb(snapshot));
  }
}
