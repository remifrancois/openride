/**
 * MockTrainerDevice — a deterministic, hardware-free TrainerDevice.
 *
 * Used for end-to-end tests (doc 2 §10) and for the in-browser demo when no real
 * trainer is connected. It records the last SIM/ERG commands it received so tests
 * can assert on them, and can emit telemetry either manually (`pushTelemetry`) or
 * automatically on a timer (`startAuto`).
 */

import type {
  TrainerDevice,
  TrainerCapabilities,
  TrainerTelemetry,
  ConnectionStatus,
  SimulationParams,
  Unsubscribe,
  CalibrationResult,
} from './types';
import { DEFAULT_CAPABILITIES } from './types';
import { debug } from '@/debug/logger';

export interface MockTrainerOptions {
  id?: string;
  name?: string;
  capabilities?: Partial<TrainerCapabilities>;
  /** Constant power (W) emitted by startAuto if no powerFn given. */
  power?: number;
  /** Cadence (rpm) emitted by startAuto. */
  cadence?: number;
  /** Optional power program: elapsedMs -> watts. */
  powerFn?: (elapsedMs: number) => number;
  /** Auto-emit interval in ms (default 1000). */
  intervalMs?: number;
}

export class MockTrainerDevice implements TrainerDevice {
  readonly transport = 'mock' as const;
  readonly id: string;
  readonly name: string;
  readonly capabilities: TrainerCapabilities;

  private _status: ConnectionStatus = 'idle';
  private telemetryCbs = new Set<(t: TrainerTelemetry) => void>();
  private statusCbs = new Set<(s: ConnectionStatus) => void>();

  private opts: Required<Pick<MockTrainerOptions, 'power' | 'cadence' | 'intervalMs'>> & {
    powerFn?: (elapsedMs: number) => number;
  };
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;

  /** Last commands received — inspected by tests. */
  lastSimulation: SimulationParams | null = null;
  lastTargetPower: number | null = null;
  lastResistanceLevel: number | null = null;
  simulationHistory: SimulationParams[] = [];

  private distanceM = 0;
  private energyKJ = 0;
  private manualPower: number | null = null;
  private inErg = false;

  constructor(options: MockTrainerOptions = {}) {
    this.id = options.id ?? 'mock-trainer';
    this.name = options.name ?? 'Mock Trainer';
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...options.capabilities };
    this.opts = {
      power: options.power ?? 200,
      cadence: options.cadence ?? 85,
      intervalMs: options.intervalMs ?? 1000,
      powerFn: options.powerFn,
    };
  }

  get status(): ConnectionStatus {
    return this._status;
  }

  async connect(): Promise<void> {
    this.setStatus('connecting');
    this.setStatus('connected');
  }

  async disconnect(): Promise<void> {
    this.stopAuto();
    this.setStatus('idle');
  }

  async setSimulation(params: SimulationParams): Promise<void> {
    this.inErg = false;
    this.lastTargetPower = null;
    this.lastSimulation = params;
    if (this.simulationHistory.length >= 1000) this.simulationHistory.shift();
    this.simulationHistory.push(params);
    debug.ble('tx', `mock sim grade ${params.gradePercent.toFixed(1)}%`, [], params);
  }

  async setTargetPower(watts: number): Promise<void> {
    this.inErg = true;
    this.lastTargetPower = watts;
    debug.ble('tx', `mock erg ${Math.round(watts)}W`);
  }

  async setResistanceLevel(level: number): Promise<void> {
    this.inErg = false;
    this.lastTargetPower = null;
    this.lastResistanceLevel = level;
    debug.ble('tx', `mock resistance ${level.toFixed(1)}`);
  }

  async release() {
    this.inErg = false;
    this.lastTargetPower = null;
    this.lastResistanceLevel = null;
    if (this.lastSimulation) this.lastSimulation = { ...this.lastSimulation, gradePercent: 0 };
  }

  setDemoPower(watts: number | null) {
    this.manualPower = watts;
    this.emitAuto(0);
  }

  async calibrate(): Promise<CalibrationResult> {
    debug.ble('tx', 'mock spindown calibration');
    return { success: true, spindownTimeMs: 8200, temperatureC: 24 };
  }

  onTelemetry(cb: (t: TrainerTelemetry) => void): Unsubscribe {
    this.telemetryCbs.add(cb);
    return () => this.telemetryCbs.delete(cb);
  }

  onStatus(cb: (s: ConnectionStatus) => void): Unsubscribe {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }

  // --- test / demo helpers ---

  /** Emit a single telemetry sample immediately. */
  pushTelemetry(sample: Partial<Omit<TrainerTelemetry, 'source'>> = {}): void {
    const power = sample.power ?? this.opts.power;
    const t: TrainerTelemetry = {
      timestamp: sample.timestamp ?? Date.now(),
      power,
      heartRateBpm: sample.heartRateBpm,
      cadence: sample.cadence ?? this.opts.cadence,
      speed: sample.speed,
      distanceM: sample.distanceM ?? this.distanceM,
      energyKJ: sample.energyKJ ?? Math.round(this.energyKJ),
      resistanceLevel: sample.resistanceLevel ?? this.lastResistanceLevel ?? undefined,
      source: this.id,
    };
    debug.log('telemetry', 'debug', 'mock telemetry', {
      power: t.power,
      cadence: t.cadence,
      distanceM: t.distanceM,
      energyKJ: t.energyKJ,
      resistanceLevel: t.resistanceLevel,
    }, 'rx');
    this.telemetryCbs.forEach((cb) => cb(t));
  }

  /** Begin emitting telemetry on a timer (browser demo mode). */
  startAuto(): void {
    if (this.timer) return;
    this.startedAt = Date.now();
    this.distanceM = 0;
    this.energyKJ = 0;
    this.emitAuto(0);
    this.timer = setInterval(() => this.emitAuto(this.opts.intervalMs / 1000), this.opts.intervalMs);
  }

  private emitAuto(dtSec: number) {
    const elapsed = Date.now() - this.startedAt;
    const programmed = this.opts.powerFn?.(elapsed) ?? this.opts.power;
    const power = this.inErg && this.lastTargetPower != null ? this.lastTargetPower : this.manualPower ?? programmed;
    const speed = power === 0 ? 0 : (15 + power / 8) / 3.6;
    this.distanceM += speed * dtSec;
    this.energyKJ += (power * dtSec) / 1000;
    this.pushTelemetry({ power, cadence: power === 0 ? 0 : this.opts.cadence, speed });
  }

  stopAuto(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private setStatus(s: ConnectionStatus): void {
    this._status = s;
    this.statusCbs.forEach((cb) => cb(s));
  }
}
