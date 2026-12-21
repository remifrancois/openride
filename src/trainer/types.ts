/**
 * Trainer domain layer — "document 1" contracts.
 *
 * This is the device abstraction the Ride Engine talks to. It never depends on a
 * specific radio transport or manufacturer. Concrete implementations live in
 * `ftms-device.ts` (Web Bluetooth) and `mock-device.ts` (deterministic replay).
 *
 * References:
 *  - docs/maps-simulation/trainer-control.md §2–§4
 *  - core/ftms-web-bluetooth-prototype.html (reference FTMS codec)
 *  - core/ride-engine-spec.md §8 (SimulationParams emitted by the ride engine)
 */

export type Unsubscribe = () => void;

export type TrainerTransport = 'ble' | 'ant' | 'fec' | 'mock';

export type ConnectionStatus =
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnecting'
  | 'failed';

export type ControlMode = 'sim' | 'erg' | 'resistance' | 'none';

/**
 * Simulation parameters pushed to the trainer in SIM mode. Field shape matches
 * the FTMS "Set Indoor Bike Simulation Parameters" command (0x11) and the
 * ride-engine spec §8 `emitSimulation` payload.
 */
export interface SimulationParams {
  /** Felt/true grade in percent (e.g. 6.5 for a 6.5% climb). */
  gradePercent: number;
  /** Coefficient of rolling resistance. */
  crr: number;
  /** Wind resistance coefficient Cw = cdA × air density (kg/m). */
  cw: number;
  /** Head/tail wind in m/s (positive = head wind). */
  windSpeedMps: number;
  riderWeightKg: number;
  bikeWeightKg: number;
}

export interface TrainerCapabilities {
  power: boolean;
  cadence: boolean;
  speed: boolean;
  /** Can it accept resistance commands at all? */
  controllable: boolean;
  spinDown?: boolean;
  /** FTMS Sim / FE-C track resistance (climb). */
  simulation: boolean;
  /** Target power (ERG). */
  erg: boolean;
  /** Target resistance level ("strength on the wheel"). */
  resistance: boolean;
  /** Maximum simulated grade in percent the device accepts (used for clamping). */
  maxGradePercent: number;
  /** Supported resistance-level range (from 0x2AD6), if advertised. */
  resistanceRange?: { min: number; max: number; increment: number };
  /** Supported target-power range in W (from 0x2AD8), if advertised. */
  powerRange?: { min: number; max: number; increment: number };
}

export interface TrainerTelemetry {
  /** ms epoch, client clock. */
  timestamp: number;
  power?: number; // watts
  avgPower?: number; // watts
  cadence?: number; // rpm
  speed?: number; // m/s (trainer-reported, usually ignored in SIM)
  /** Trainer-reported cumulative distance (m). */
  distanceM?: number;
  /** Current resistance level reported by the trainer. */
  resistanceLevel?: number;
  /** Expended energy (kJ) reported by the trainer. */
  energyKJ?: number;
  /** Heart rate (bpm) if the trainer relays it. */
  heartRateBpm?: number;
  source: string; // device id
}

export interface CalibrationResult {
  success: boolean;
  spindownTimeMs?: number;
  temperatureC?: number;
}

/**
 * The single seam between the app/ride-engine and any physical trainer.
 * All control methods are no-ops (resolved) when the matching capability is absent.
 */
export interface TrainerNotice {
  kind: 'control-lost' | 'stopped' | 'calibration' | 'warning';
  message: string;
}

export interface TrainerDevice {
  readonly id: string;
  readonly name: string;
  readonly transport: TrainerTransport;
  readonly capabilities: TrainerCapabilities;
  readonly status: ConnectionStatus;

  connect(): Promise<void>;
  disconnect(): Promise<void>;
  /** Cancel queued load changes and stop applying resistance. */
  release?(): Promise<void>;
  readonly controlIssue?: string;
  onNotice?(cb: (notice: TrainerNotice) => void): Unsubscribe;

  // Control
  setSimulation(params: SimulationParams): Promise<void>;
  setTargetPower(watts: number): Promise<void>;
  setResistanceLevel(percent: number): Promise<void>;

  // Telemetry
  onTelemetry(cb: (t: TrainerTelemetry) => void): Unsubscribe;
  onStatus(cb: (s: ConnectionStatus) => void): Unsubscribe;

  // Maintenance
  calibrate?(): Promise<CalibrationResult>;
}

export const DEFAULT_CAPABILITIES: TrainerCapabilities = {
  power: true,
  cadence: true,
  speed: true,
  controllable: true,
  simulation: true,
  erg: true,
  resistance: true,
  maxGradePercent: 20,
  resistanceRange: { min: 0, max: 100, increment: 1 },
  powerRange: { min: 0, max: 2000, increment: 1 },
};
