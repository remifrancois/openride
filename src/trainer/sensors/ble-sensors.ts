/**
 * Web Bluetooth sensor implementations (power meter / HR / cadence-speed).
 *
 * Each connects to its standard GATT service, subscribes to the measurement
 * characteristic, decodes frames with the pure codecs, and emits normalized
 * SensorReadings. All BLE frames are logged to the debug console when Debug ON.
 */

import type { ConnectionStatus, Unsubscribe } from '../types';
import type { SensorHandle, SensorKind, SensorReading } from './types';
import {
  CPS_SERVICE,
  CHR_CYCLING_POWER_MEASUREMENT,
  HRS_SERVICE,
  CHR_HEART_RATE_MEASUREMENT,
  CSC_SERVICE,
  CHR_CSC_MEASUREMENT,
  parseCyclingPowerMeasurement,
  parseHeartRateMeasurement,
  parseCscMeasurement,
  RevolutionCadence,
  RevolutionSpeed,
} from './codecs';
import { debug } from '@/debug/logger';

export function isWebBluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth?.requestDevice;
}

abstract class BleSensorBase implements SensorHandle {
  abstract readonly kind: SensorKind;
  protected device: BluetoothDevice | null = null;
  protected server: BluetoothRemoteGATTServer | null = null;
  private characteristic?: BluetoothRemoteGATTCharacteristic;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private _status: ConnectionStatus = 'idle';
  private dataCbs = new Set<(r: SensorReading) => void>();
  private statusCbs = new Set<(s: ConnectionStatus) => void>();

  protected abstract readonly serviceUuid: number;
  protected abstract readonly charUuid: number;
  protected abstract decode(dv: DataView): SensorReading | null;

  get id(): string {
    return this.device?.id ?? `${this.kind}-sensor`;
  }
  get name(): string {
    return this.device?.name ?? this.kind;
  }
  get status(): ConnectionStatus {
    return this._status;
  }

  async connect(): Promise<void> {
    if (!isWebBluetoothAvailable()) {
      throw new Error('Web Bluetooth is unavailable (unsupported browser or insecure context).');
    }
    this.setStatus('scanning');
    debug.info('plugin', `Requesting ${this.kind} device (service 0x${this.serviceUuid.toString(16)})`);
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [this.serviceUuid] }],
    });
    this.device = device;
    this.setStatus('connecting');
    try {
      await this.attach(++this.generation);
      device.addEventListener('gattserverdisconnected', this.lost);
      this.setStatus('connected');
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  protected resetReadings() { /* stateless by default */ }

  private async attach(generation: number) {
    if (!this.device?.gatt) throw new Error('Sensor does not expose Bluetooth GATT.');
    const server = await this.device.gatt.connect();
    if (generation !== this.generation) {
      server.disconnect();
      throw new Error('Sensor connection cancelled.');
    }
    this.server = server;
    const svc = await server.getPrimaryService(this.serviceUuid);
    const chr = await svc.getCharacteristic(this.charUuid);
    await chr.startNotifications();
    if (!server.connected || generation !== this.generation) throw new Error('Sensor disconnected during setup.');
    this.resetReadings();
    this.characteristic = chr;
    chr.addEventListener('characteristicvaluechanged', this.handleValue);
  }

  private lost = () => {
    if (this.status !== 'connected') return;
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.handleValue);
    this.characteristic = undefined;
    this.attempt = 0;
    this.setStatus('reconnecting');
    this.reconnect();
  };

  private reconnect() {
    if (this.attempt >= 5) {
      this.server?.disconnect();
      this.setStatus('failed');
      return;
    }
    const generation = this.generation;
    this.timer = setTimeout(async () => {
      if (generation !== this.generation) return;
      try {
        await this.attach(generation);
        this.setStatus('connected');
      } catch {
        if (generation === this.generation) this.reconnect();
      }
    }, 1000 * 2 ** this.attempt++);
  }

  private handleValue = (e: Event): void => {
    const chr = e.target as BluetoothRemoteGATTCharacteristic;
    if (!chr.value) return;
    const bytes = new Uint8Array(chr.value.buffer, chr.value.byteOffset, chr.value.byteLength);
    let reading: SensorReading | null;
    try {
      reading = this.decode(chr.value);
    } catch {
      debug.warn('ble', 'Ignored truncated sensor packet.');
      return;
    }
    debug.ble('rx', `${this.kind} 0x${this.charUuid.toString(16)}`, bytes, reading ?? undefined);
    if (reading) this.dataCbs.forEach((cb) => cb(reading));
  };

  onData(cb: (r: SensorReading) => void): Unsubscribe {
    this.dataCbs.add(cb);
    return () => this.dataCbs.delete(cb);
  }

  onStatus(cb: (s: ConnectionStatus) => void): Unsubscribe {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }

  async disconnect(): Promise<void> {
    this.setStatus('disconnecting');
    this.generation++;
    clearTimeout(this.timer);
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.handleValue);
    this.characteristic = undefined;
    this.device?.removeEventListener('gattserverdisconnected', this.lost);
    try {
      this.server?.disconnect();
    } finally {
      this.server = null;
      this.setStatus('idle');
    }
  }

  protected setStatus(s: ConnectionStatus): void {
    this._status = s;
    this.statusCbs.forEach((cb) => cb(s));
  }
}

export class BlePowerMeter extends BleSensorBase {
  readonly kind = 'power-meter' as const;
  protected readonly serviceUuid = CPS_SERVICE;
  protected readonly charUuid = CHR_CYCLING_POWER_MEASUREMENT;
  protected resetReadings() { this.cadence.reset(); }
  private cadence = new RevolutionCadence(1024);

  protected decode(dv: DataView): SensorReading | null {
    const m = parseCyclingPowerMeasurement(dv);
    const reading: SensorReading = { timestamp: Date.now(), power: m.powerW >= -500 && m.powerW <= 5000 ? Math.max(0, m.powerW) : undefined };
    if (m.cumulativeCrankRevs !== undefined && m.lastCrankEventTime !== undefined) {
      const rpm = this.cadence.update(m.cumulativeCrankRevs, m.lastCrankEventTime);
      if (rpm !== null && rpm <= 250) reading.cadenceRpm = Math.round(rpm);
    }
    return reading;
  }
}

export class BleHeartRate extends BleSensorBase {
  readonly kind = 'heart-rate' as const;
  protected readonly serviceUuid = HRS_SERVICE;
  protected readonly charUuid = CHR_HEART_RATE_MEASUREMENT;

  protected decode(dv: DataView): SensorReading | null {
    const { heartRateBpm } = parseHeartRateMeasurement(dv);
    return heartRateBpm > 0 && heartRateBpm <= 250 ? { timestamp: Date.now(), heartRateBpm } : null;
  }
}

export class BleCadenceSpeed extends BleSensorBase {
  readonly kind = 'cadence-speed' as const;
  protected readonly serviceUuid = CSC_SERVICE;
  protected readonly charUuid = CHR_CSC_MEASUREMENT;
  protected resetReadings() { this.cadence.reset(); this.speed.reset(); }
  private cadence = new RevolutionCadence(1024);
  private speed = new RevolutionSpeed(2.105, 1024);

  protected decode(dv: DataView): SensorReading | null {
    const m = parseCscMeasurement(dv);
    const reading: SensorReading = { timestamp: Date.now() };
    if (m.cumulativeCrankRevs !== undefined && m.lastCrankEventTime !== undefined) {
      const rpm = this.cadence.update(m.cumulativeCrankRevs, m.lastCrankEventTime);
      if (rpm !== null && rpm <= 250) reading.cadenceRpm = Math.round(rpm);
    }
    if (m.cumulativeWheelRevs !== undefined && m.lastWheelEventTime !== undefined) {
      const mps = this.speed.update(m.cumulativeWheelRevs, m.lastWheelEventTime);
      if (mps !== null) reading.speedMps = mps;
    }
    return reading;
  }
}
