/**
 * Device plugin system — the extensible seam that lets OpenRide (and the
 * community, per the Hardware SDK) support new trainers/sensors without touching
 * the core. Each plugin knows how to discover + connect one device class over
 * one transport and returns a normalized handle.
 */

import type { TrainerDevice } from '../types';
import type { SensorHandle } from '../sensors/types';

export type PluginProtocol = 'ble-ftms' | 'ble-cps' | 'ble-hrs' | 'ble-csc' | 'ant-fec' | 'mock';
export type PluginKind = 'trainer' | 'power-meter' | 'heart-rate' | 'cadence-speed';

export type DeviceHandle =
  | { type: 'trainer'; device: TrainerDevice }
  | { type: 'sensor'; sensor: SensorHandle };

export interface DevicePlugin {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly kind: PluginKind;
  readonly protocol: PluginProtocol;
  /** Can this plugin be used in the current environment right now? */
  isAvailable(): boolean;
  /** Human note when unavailable (e.g. "needs an ANT+ bridge"). */
  unavailableReason(): string | undefined;
  /** Discover + connect a device; resolves to a normalized handle. */
  connect(): Promise<DeviceHandle>;
}
