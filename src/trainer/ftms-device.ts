/**
 * BleFtmsTrainer — Web Bluetooth implementation of the TrainerDevice contract.
 *
 * Wraps the FTMS codec and manages the connection lifecycle, telemetry
 * notifications, and control-point writes. Only runs in a secure browser
 * context (Chrome/Edge desktop or Android). See doc 1 §5.
 */

import { insecureDeviceContext } from './access';
import type {
  TrainerDevice,
  TrainerNotice,
  TrainerCapabilities,
  TrainerTelemetry,
  ConnectionStatus,
  SimulationParams,
  Unsubscribe,
  CalibrationResult,
} from './types';
import {
  FTMS_SERVICE,
  CHR_INDOOR_BIKE,
  CHR_CONTROL_POINT,
  CHR_FEATURE,
  CHR_SUPPORTED_RESISTANCE_RANGE,
  CHR_SUPPORTED_POWER_RANGE,
  CHR_FITNESS_MACHINE_STATUS,
  parseIndoorBikeData,
  parseFeature,
  parseSupportedResistanceRange,
  parseSupportedPowerRange,
  parseMachineStatus,
  buildRequestControl,
  buildStart,
  buildStop,
  buildSetErg,
  buildSetSim,
  buildSetResistance,
  buildSpinDownControl,
  parseSpinDownResponse,
  fitRange,
} from './ftms-codec';
import { detectTrainerBrand, BRAND_NAME_PREFIXES } from './brands';
import { debug } from '@/debug/logger';

import { FtmsControl, FtmsError } from './ftms-control';

export function isWebBluetoothAvailable(): boolean {
  return !insecureDeviceContext() && typeof navigator !== 'undefined' && typeof navigator.bluetooth?.requestDevice === 'function';
}

const noControl: TrainerCapabilities = {
  power: false, cadence: false, speed: true, controllable: false, simulation: false,
  erg: false, resistance: false, spinDown: false, maxGradePercent: 20,
};
const MAX_RECONNECTS = 5;

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Bluetooth operation failed.';
}

export class BleFtmsTrainer implements TrainerDevice {
  readonly transport = 'ble' as const;
  private device: BluetoothDevice | null = null;
  private control: FtmsControl | null = null;
  private state: ConnectionStatus = 'idle';
  private caps = { ...noControl };
  private telemetryCbs = new Set<(t: TrainerTelemetry) => void>();
  private statusCbs = new Set<(s: ConnectionStatus) => void>();
  private noticeCbs = new Set<(notice: TrainerNotice) => void>();
  private cleanup: Unsubscribe[] = [];
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private session = 0;
  private targetVersion = 0;
  private started = false;
  private stopping: Promise<void> | null = null;
  private finishCalibration?: (ok: boolean) => void;
  controlIssue?: string;

  get id() { return this.device?.id ?? 'ble-ftms'; }
  get name() { return this.device?.name ?? 'FTMS trainer'; }
  get status() { return this.state; }
  get capabilities() { return this.caps; }

  onTelemetry(cb: (t: TrainerTelemetry) => void): Unsubscribe {
    this.telemetryCbs.add(cb);
    return () => this.telemetryCbs.delete(cb);
  }
  onStatus(cb: (s: ConnectionStatus) => void): Unsubscribe {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }
  onNotice(cb: (notice: TrainerNotice) => void): Unsubscribe {
    this.noticeCbs.add(cb);
    return () => this.noticeCbs.delete(cb);
  }

  private notify(kind: TrainerNotice['kind'], message: string) {
    this.noticeCbs.forEach(cb => cb({ kind, message }));
  }

  private setStatus(status: ConnectionStatus) {
    this.state = status;
    debug.info('plugin', 'FTMS ' + status);
    this.statusCbs.forEach(cb => cb(status));
  }

  async connect(): Promise<void> {
    if (!isWebBluetoothAvailable()) throw new Error('Web Bluetooth is unavailable. Use Chrome or Edge on localhost or HTTPS.');
    if (this.state !== 'idle' && this.state !== 'failed') return;
    const generation = ++this.session;
    this.setStatus('scanning');
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [FTMS_SERVICE] }, ...BRAND_NAME_PREFIXES.map(namePrefix => ({ namePrefix }))],
        optionalServices: [FTMS_SERVICE],
      });
      if (generation !== this.session) return;
      this.device = device;
      this.setStatus('connecting');
      await this.setup(generation);
      this.assertCurrent(generation);
      this.attempt = 0;
      this.setStatus('connected');
    } catch (error) {
      if (generation === this.session) {
        this.cleanupConnection(true);
        this.setStatus('failed');
      }
      throw error;
    }
  }

  private assertCurrent(generation: number) {
    if (this.session !== generation) throw new Error('Bluetooth connection cancelled.');
  }

  private async setup(generation: number): Promise<void> {
    const device = this.device;
    if (!device?.gatt) throw new Error('This trainer has no Bluetooth GATT service.');
    this.controlIssue = undefined;
    this.started = false;
    const server = await device.gatt.connect();
    if (generation !== this.session) {
      server.disconnect();
      throw new Error('Bluetooth connection cancelled.');
    }
    const svc = await server.getPrimaryService(FTMS_SERVICE);
    const read = async (id: number) => (await svc.getCharacteristic(id)).readValue();
    const subscribe = async (id: number, handle: (view: DataView) => void) => {
      const chr = await svc.getCharacteristic(id);
      this.assertCurrent(generation);
      const change = () => {
        if (!chr.value || generation !== this.session) return;
        try {
          const dv = chr.value;
          debug.ble('rx', 'FTMS 0x' + id.toString(16), new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
          handle(dv);
        } catch (error) {
          debug.warn('ble', 'Ignored malformed FTMS notification', message(error));
        }
      };
      chr.addEventListener('characteristicvaluechanged', change);
      this.cleanup.push(() => chr.removeEventListener('characteristicvaluechanged', change));
      await chr.startNotifications();
      this.assertCurrent(generation);
      return chr;
    };

    let caps = { ...noControl, maxGradePercent: detectTrainerBrand(device.name).maxGradePercent };
    try {
      const f = parseFeature(await read(CHR_FEATURE));
      caps = {
        ...caps, power: f.power, cadence: f.cadence, simulation: f.simTarget,
        erg: f.ergTarget, resistance: f.resistanceTarget, spinDown: f.spinDown,
        controllable: f.ergTarget || f.simTarget || f.resistanceTarget || f.spinDown,
      };
    } catch {
      this.controlIssue = 'Feature discovery unavailable. Reading telemetry only.';
    }
    if (caps.resistance) {
      try {
        const range = parseSupportedResistanceRange(await read(CHR_SUPPORTED_RESISTANCE_RANGE));
        if (range.max > range.min && range.increment > 0) caps.resistanceRange = range;
      } catch { /* Optional on some firmware. */ }
    }
    if (caps.erg) {
      try {
        const range = parseSupportedPowerRange(await read(CHR_SUPPORTED_POWER_RANGE));
        if (range.max > range.min && range.increment > 0) caps.powerRange = range;
      } catch { /* Use the conservative default range. */ }
    }
    this.assertCurrent(generation);
    this.caps = caps;
    await subscribe(CHR_INDOOR_BIKE, this.telemetry);
    try {
      await subscribe(CHR_FITNESS_MACHINE_STATUS, this.machineStatus);
    } catch {
      this.caps.spinDown = false; // no status = no way to confirm a calibration
    }
    if (this.caps.controllable) {
      try {
        const point = await subscribe(CHR_CONTROL_POINT, view => this.control?.indicate(view));
        this.control = new FtmsControl(point);
        await this.control.request(buildRequestControl(), 'control request');
        // Pairing grants control only. Start is sent with the first ride target.
      } catch (error) {
        this.assertCurrent(generation);
        this.disableControl('Telemetry only. ' + message(error));
      }
    } else {
      this.controlIssue ??= 'Telemetry only. The trainer did not advertise resistance control.';
    }
    this.assertCurrent(generation);
    if (!server.connected) throw new Error('Trainer disconnected during setup.');
    device.addEventListener('gattserverdisconnected', this.lost);
    this.cleanup.push(() => device.removeEventListener('gattserverdisconnected', this.lost));
  }

  private telemetry = (view: DataView) => {
    const d = parseIndoorBikeData(view);
    const t: TrainerTelemetry = {
      timestamp: Date.now(), source: this.id,
      power: d.powerW != null && d.powerW >= -500 && d.powerW <= 5000 ? Math.max(0, d.powerW) : undefined,
      avgPower: d.avgPowerW,
      cadence: d.cadenceRpm != null && d.cadenceRpm <= 250 ? d.cadenceRpm : undefined,
      speed: d.speedKmh != null && d.speedKmh < 200 ? d.speedKmh / 3.6 : undefined,
      distanceM: d.totalDistanceM,
      resistanceLevel: d.resistanceLevel,
      energyKJ: d.totalEnergyKcal != null && d.totalEnergyKcal !== 0xffff ? d.totalEnergyKcal * 4.184 : undefined,
      heartRateBpm: d.heartRateBpm && d.heartRateBpm <= 250 ? d.heartRateBpm : undefined,
    };
    if (t.power != null) this.caps.power = true;
    if (t.cadence != null) this.caps.cadence = true;
    this.telemetryCbs.forEach(cb => cb(t));
  };

  private machineStatus = (view: DataView) => {
    const status = parseMachineStatus(view);
    switch (status.event) {
      case 'spin-down-status':
        if (status.spinDown === 'success') this.finishCalibration?.(true);
        if (status.spinDown === 'error') this.finishCalibration?.(false);
        if (status.spinDown === 'stop-pedaling' && this.finishCalibration) this.notify('calibration', 'Stop pedalling and let the wheel coast.');
        break;
      case 'control-permission-lost':
      case 'reset':
        this.disableControl('Trainer control lost. Close other trainer apps and reconnect.');
        break;
      case 'paused-by-user':
      case 'stopped-by-user':
      case 'stopped-safety-key':
        this.started = false;
        this.targetVersion++;
        if (!this.stopping) this.notify('stopped', 'The trainer stopped. Check the trainer before resuming.');
        break;
    }
  };

  private disableControl(issue: string) {
    this.control?.close(issue);
    this.control = null;
    this.targetVersion++;
    this.started = false;
    this.finishCalibration?.(false);
    this.caps = { ...this.caps, controllable: false, simulation: false, erg: false, resistance: false, spinDown: false };
    this.controlIssue = issue;
    this.notify('control-lost', issue);
  }

  private async target(command: Uint8Array, label: string) {
    const link = this.control;
    if (!link || this.state !== 'connected' || this.finishCalibration) return;
    const version = ++this.targetVersion;
    const current = () => link === this.control && version === this.targetVersion;
    try {
      if (this.stopping) await this.stopping;
      if (!current()) return;
      if (!this.started) {
        const response = await link.request(buildStart(), 'start', () => current() && !this.started);
        if (response && this.control === link) this.started = true;
      }
      if (this.started && current()) await link.request(command, label, current);
    } catch (error) {
      if (link !== this.control) return;
      if (error instanceof FtmsError && error.resultCode === 5) {
        this.disableControl(message(error));
      } else if (!(error instanceof FtmsError)) {
        // If a target is unconfirmed, end this GATT connection so a late
        // response cannot be mistaken for an acknowledgement after resume.
        this.device?.gatt?.disconnect();
      }
      throw error;
    }
  }

  async setSimulation(p: SimulationParams): Promise<void> {
    if (!this.caps.simulation) return;
    if (![p.gradePercent, p.windSpeedMps, p.crr, p.cw].every(Number.isFinite)) throw new Error('Invalid simulation parameters.');
    const limit = this.caps.maxGradePercent;
    const grade = Math.max(-limit, Math.min(limit, p.gradePercent));
    await this.target(buildSetSim(grade, p.crr, p.cw, p.windSpeedMps), 'road grade');
  }

  async setTargetPower(watts: number): Promise<void> {
    if (!this.caps.erg) return;
    const range = this.caps.powerRange ?? { min: 0, max: 1500, increment: 1 };
    const value = fitRange(Math.max(0, watts), range);
    await this.target(buildSetErg(value), 'power target');
  }

  async setResistanceLevel(level: number): Promise<void> {
    if (!this.caps.resistance) return;
    const range = this.caps.resistanceRange ?? { min: 0, max: 25.5, increment: 0.1 };
    const value = fitRange(level, range);
    const bytes = buildSetResistance(value);
    // FTMS 1.0.1 uses a single byte. Trainers with wider advertised
    // ranges use the two-byte encoding also used in the status message.
    const short = range.min >= 0 && range.max <= 25.5;
    await this.target(short ? bytes.slice(0, 2) : bytes, 'resistance');
  }

  release(): Promise<void> {
    this.targetVersion++; // invalidate queued loads before any awaits
    if (this.stopping) return this.stopping;
    const link = this.control;
    if (!link) return Promise.resolve();
    this.stopping = link.request(buildStop(), 'stop', () => this.started && this.control === link)
      .then(() => { this.started = false; })
      .catch(error => {
        if (link !== this.control) return;
        this.device?.gatt?.disconnect();
        throw error;
      })
      .finally(() => { this.stopping = null; });
    return this.stopping;
  }

  async calibrate(): Promise<CalibrationResult> {
    const link = this.control;
    if (!link || !this.caps.spinDown || this.started || this.finishCalibration) return { success: false };
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.finishCalibration?.(false);
        if (link === this.control) void link.request(buildSpinDownControl(false), 'cancel calibration').catch(() => undefined);
      }, 90_000);
      this.finishCalibration = success => {
        clearTimeout(timer);
        this.finishCalibration = undefined;
        resolve({ success });
      };
      void link.request(buildSpinDownControl(), 'calibration').then(response => {
        if (!response || !this.finishCalibration || link !== this.control) return;
        const { targetSpeedLowKmh: low, targetSpeedHighKmh: high } = parseSpinDownResponse(response);
        if (low && high) this.notify('calibration', 'Pedal to ' + low.toFixed(1) + '–' + high.toFixed(1) + ' km/h and wait for the coast signal.');
      }).catch(() => this.finishCalibration?.(false));
    });
  }

  private cleanupConnection(disconnect: boolean) {
    for (const unsubscribe of this.cleanup.splice(0)) unsubscribe();
    this.targetVersion++;
    this.finishCalibration?.(false);
    this.control?.close();
    this.control = null;
    this.started = false;
    if (disconnect && this.device?.gatt?.connected) this.device.gatt.disconnect();
  }

  async disconnect(): Promise<void> {
    clearTimeout(this.reconnectTimer);
    this.attempt = 0;
    this.setStatus('disconnecting');
    try {
      await this.release();
    } finally {
      this.session++;
      this.cleanupConnection(true);
      this.setStatus('idle');
    }
  }

  private lost = () => {
    if (this.state !== 'connected') return;
    this.session++;
    this.cleanupConnection(false);
    this.setStatus('reconnecting');
    this.scheduleReconnect();
  };

  private scheduleReconnect() {
    if (this.state !== 'reconnecting') return;
    if (this.attempt >= MAX_RECONNECTS) {
      this.setStatus('failed');
      return;
    }
    const generation = this.session;
    this.reconnectTimer = setTimeout(async () => {
      if (generation !== this.session || this.state !== 'reconnecting') return;
      try {
        await this.setup(generation);
        this.assertCurrent(generation);
        this.attempt = 0;
        this.setStatus('connected');
      } catch (error) {
        if (generation !== this.session) return;
        this.cleanupConnection(true);
        debug.warn('ble', 'Trainer reconnect failed', message(error));
        this.scheduleReconnect();
      }
    }, 1000 * 2 ** this.attempt++);
  }
}
