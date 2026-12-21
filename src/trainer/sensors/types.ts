/**
 * Sensor handle contracts — non-trainer devices (power meters, HR straps,
 * cadence/speed sensors) that feed telemetry into the ride pipeline.
 */

import type { ConnectionStatus, Unsubscribe } from '../types';

export type SensorKind = 'power-meter' | 'heart-rate' | 'cadence-speed';

export interface SensorReading {
  timestamp: number;
  power?: number; // watts
  cadenceRpm?: number;
  heartRateBpm?: number;
  speedMps?: number;
}

export interface SensorHandle {
  readonly id: string;
  readonly name: string;
  readonly kind: SensorKind;
  readonly status: ConnectionStatus;
  onData(cb: (r: SensorReading) => void): Unsubscribe;
  onStatus(cb: (s: ConnectionStatus) => void): Unsubscribe;
  disconnect(): Promise<void>;
}
