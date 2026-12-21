/**
 * AntFecTrainer — TrainerDevice over an ANT+ USB stick (WebUSB).
 *
 * Channel setup follows the standard FE-C slave sequence (reset → network key →
 * assign → id → period → freq → open), pairing with any FE-C device in range
 * (wildcard id). Telemetry comes from broadcast pages 16/25; control goes out
 * as acknowledged pages 48/49/51.
 */

import type {
  TrainerDevice,
  TrainerNotice,
  TrainerCapabilities,
  TrainerTelemetry,
  ConnectionStatus,
  SimulationParams,
  Unsubscribe,
  CalibrationResult,
} from '../types';
import { AntUsbStick } from './ant-usb-driver';
import {
  MSG, type AntMessage, buildRequestPage, buildFecUserConfiguration,
  buildFecWind, parseFecCalibration,
  buildResetSystem,
  buildSetNetworkKey,
  buildAssignChannel,
  buildSetChannelId,
  buildSetChannelPeriod,
  buildSetChannelRfFreq,
  buildOpenChannel,
  buildCloseChannel,
  buildFecTargetPower,
  buildFecTrackResistance,
  buildFecBasicResistance,
  buildFecSpinDownRequest,
  parseFecBroadcast,
} from './ant-codec';
import { debug } from '@/debug/logger';

const CHANNEL = 0;
const PAIRING_TIMEOUT_MS = 15_000;
const TX_TIMEOUT_MS = 2500;

/** WebUSB write success and an ANT radio acknowledgement are separate events. */
export class AntFecTrainer implements TrainerDevice {
  readonly transport = 'ant' as const;
  readonly id = 'ant-fec-0';
  private _status: ConnectionStatus = 'idle';
  private caps: TrainerCapabilities = {
    power: true, cadence: true, speed: true, controllable: false, simulation: false,
    erg: false, resistance: false, maxGradePercent: 20,
  };
  private telemetryCbs = new Set<(t: TrainerTelemetry) => void>();
  private statusCbs = new Set<(s: ConnectionStatus) => void>();
  private noticeCbs = new Set<(notice: TrainerNotice) => void>();
  private cleanup: Unsubscribe[] = [];
  private pending = new Set<(error: Error) => void>();
  private tail: Promise<unknown> = Promise.resolve();
  private version = 0;
  private running = false;
  private lastBroadcast = 0;
  private watchdog?: ReturnType<typeof setInterval>;
  private userConfig = '';
  private windConfig = '';
  private calibration?: (result: CalibrationResult) => void;
  controlIssue?: string;

  constructor(private readonly stick = new AntUsbStick()) {}
  get name() { return 'ANT+ FE-C (' + this.stick.productName + ')'; }
  get capabilities() { return this.caps; }
  get status() { return this._status; }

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
  private setStatus(s: ConnectionStatus) {
    this._status = s;
    debug.info('plugin', 'ANT+ FE-C ' + s);
    this.statusCbs.forEach(cb => cb(s));
  }

  private waitFor(accept: (msg: AntMessage) => boolean, timeout: number, label: string,
    frame?: Uint8Array): Promise<AntMessage> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        unsub();
        clearTimeout(timer);
        this.pending.delete(fail);
      };
      const fail = (error: Error) => { cleanup(); reject(error); };
      const timer = setTimeout(() => fail(new Error('ANT+ timeout waiting for ' + label + '.')), timeout);
      const unsub = this.stick.onMessage(msg => {
        try {
          if (accept(msg)) { cleanup(); resolve(msg); }
        } catch (error) { fail(error as Error); }
      });
      this.pending.add(fail);
      if (frame) void this.stick.send(frame).catch(fail);
    });
  }

  private async send(frame: Uint8Array) {
    const id = frame[2];
    await this.waitFor(({ msgId, payload: p }) => {
      if (id === MSG.RESET_SYSTEM && msgId === MSG.STARTUP) return true;
      if (msgId !== MSG.CHANNEL_RESPONSE || p.length < 3 || p[0] !== CHANNEL) return false;
      if (id === MSG.ACKNOWLEDGED_DATA && p[1] === 1) {
        if (p[2] === 5) return true; // EVENT_TRANSFER_TX_COMPLETED
        if (p[2] === 6) throw new Error('ANT+ radio transfer failed. Check trainer range.');
      }
      if (p[1] !== id) return false;
      if (p[2] !== 0) throw new Error('ANT+ adapter rejected command ' + id + ' (code ' + p[2] + ').');
      return id !== MSG.ACKNOWLEDGED_DATA;
    }, TX_TIMEOUT_MS, 'command ' + id, frame);
  }

  private receive = ({ msgId, payload }: AntMessage) => {
    if (payload[0] !== CHANNEL) return;
    if (msgId === MSG.CHANNEL_RESPONSE && payload[1] === 1 && [1, 7, 8].includes(payload[2])) {
      if (this.status === 'connected') this.lost(new Error('ANT+ channel lost.'));
      return;
    }
    if (msgId !== MSG.BROADCAST_DATA && msgId !== MSG.ACKNOWLEDGED_DATA) return;
    if (payload.length < 9) return;
    this.lastBroadcast = Date.now();
    const page = parseFecBroadcast(payload);
    if (page) {
      this.telemetryCbs.forEach(cb => cb({
        timestamp: this.lastBroadcast, source: this.id,
        ...(page.page === 25 ? { power: page.powerW, cadence: page.cadenceRpm } :
          { speed: page.speedMps, heartRateBpm: page.heartRateBpm }),
      }));
    } else if (payload[1] === 1) {
      const response = parseFecCalibration(payload);
      if (response) this.calibration?.(response);
    } else if (payload[1] === 71 && [1, 2, 3].includes(payload[4])) {
      this.noticeCbs.forEach(cb => cb({ kind: 'stopped', message: 'Trainer rejected FE-C command ' + payload[2] + '.' }));
    }
  };

  async connect() {
    this.setStatus('scanning');
    try {
      await this.stick.open();
      this.setStatus('connecting');
      this.cleanup.push(this.stick.onFailure(this.lost), this.stick.onMessage(this.receive));
      for (const frame of [buildResetSystem(), buildSetNetworkKey(), buildAssignChannel(CHANNEL),
        buildSetChannelId(CHANNEL), buildSetChannelPeriod(CHANNEL), buildSetChannelRfFreq(CHANNEL),
        buildOpenChannel(CHANNEL)]) await this.send(frame);

      await this.waitFor(msg => msg.msgId === MSG.BROADCAST_DATA && msg.payload[0] === CHANNEL &&
        parseFecBroadcast(msg.payload)?.page === 25, PAIRING_TIMEOUT_MS, 'a trainer power broadcast');
      // Page 54 advertises basic, target power and simulation independently.
      const response = this.waitFor(m => m.msgId === MSG.BROADCAST_DATA && m.payload[0] === CHANNEL &&
        m.payload[1] === 54 && m.payload.length >= 9, 3000, 'trainer capabilities');
      try {
        const [answer] = await Promise.all([response, this.send(buildRequestPage(CHANNEL, 54))]);
        const flags = answer.payload[8];
        this.caps = {
          ...this.caps, controllable: !!(flags & 7), resistance: !!(flags & 1),
          erg: !!(flags & 2), simulation: !!(flags & 4),
        };
        this.controlIssue = this.caps.controllable ? undefined : 'ANT+ telemetry only.';
      } catch {
        if (!this.stick.connected || this.status === 'failed') throw new Error('ANT+ USB adapter lost.');
        this.caps = { ...this.caps, controllable: false, resistance: false, erg: false, simulation: false };
        this.controlIssue = 'ANT+ capabilities unavailable. Reading power only.';
      }
      this.setStatus('connected');
      this.watchdog = setInterval(() => {
        if (Date.now() - this.lastBroadcast > 5000) this.lost(new Error('ANT+ trainer stopped broadcasting.'));
      }, 1000);
    } catch (error) {
      await this.close();
      this.setStatus('failed');
      throw error;
    }
  }

  private lost = (reason: Error) => {
    if (this.status === 'disconnecting' || this.status === 'idle' || this.status === 'failed') return;
    this.controlIssue = reason.message;
    this.setStatus('failed');
    void this.close();
  };

  private async close() {
    this.version++;
    clearInterval(this.watchdog);
    this.calibration?.({ success: false });
    this.pending.forEach(cancel => cancel(new Error('ANT+ connection closed.')));
    for (const unsubscribe of this.cleanup.splice(0)) unsubscribe();
    this.userConfig = this.windConfig = '';
    this.running = false;
    await this.stick.close();
  }

  async disconnect() {
    this.setStatus('disconnecting');
    try {
      await this.release();
      if (this.stick.connected) await this.stick.send(buildCloseChannel(CHANNEL));
    } finally {
      await this.close();
      this.setStatus('idle');
    }
  }

  private enqueue(op: (current: () => boolean) => Promise<void>, stop = false) {
    const version = ++this.version;
    const run = this.tail.then(async () => {
      const current = () => this.stick.connected && (stop || version === this.version);
      if (current()) await op(current);
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  async setSimulation(p: SimulationParams) {
    if (!this.caps.simulation || this.status !== 'connected' || this.calibration) return;
    if (!Object.values(p).every(Number.isFinite)) throw new Error('Invalid simulation parameters.');
    const grade = Math.max(-this.caps.maxGradePercent, Math.min(this.caps.maxGradePercent, p.gradePercent));
    return this.enqueue(async current => {
      const weights = p.riderWeightKg + '/' + p.bikeWeightKg;
      if (weights !== this.userConfig) {
        await this.send(buildFecUserConfiguration(CHANNEL, p.riderWeightKg, p.bikeWeightKg));
        this.userConfig = weights;
      }
      const wind = p.cw.toFixed(2) + '/' + p.windSpeedMps.toFixed(1);
      if (current() && this.windConfig !== wind) {
        this.running = true;
        await this.send(buildFecWind(CHANNEL, p.cw, p.windSpeedMps));
        this.windConfig = wind;
      }
      if (!current()) return;
      this.running = true;
      await this.send(buildFecTrackResistance(CHANNEL, grade, p.crr));
    });
  }

  async setTargetPower(watts: number) {
    if (!this.caps.erg || this.status !== 'connected' || this.calibration) return;
    if (!Number.isFinite(watts)) throw new Error('Invalid target power.');
    return this.enqueue(async () => {
      this.running = true;
      await this.send(buildFecTargetPower(CHANNEL, Math.min(2000, watts)));
    });
  }

  async setResistanceLevel(level: number) {
    if (!this.caps.resistance || this.status !== 'connected' || this.calibration) return;
    if (!Number.isFinite(level)) throw new Error('Invalid resistance.');
    return this.enqueue(async () => {
      this.running = true;
      await this.send(buildFecBasicResistance(CHANNEL, level));
    });
  }

  release() {
    return this.enqueue(async () => {
      if (!this.running) return;
      const frame = this.caps.resistance ? buildFecBasicResistance(CHANNEL, 0)
        : this.caps.simulation ? buildFecTrackResistance(CHANNEL, 0, 0) : buildFecTargetPower(CHANNEL, 0);
      await this.send(frame);
      this.running = false;
      this.windConfig = '';
    }, true);
  }

  async calibrate(): Promise<CalibrationResult> {
    if (this.status !== 'connected' || !this.caps.controllable || this.running || this.calibration) return { success: false };
    return new Promise(resolve => {
      const timer = setTimeout(() => this.calibration?.({ success: false }), 90_000);
      this.calibration = result => {
        clearTimeout(timer);
        this.calibration = undefined;
        resolve(result);
      };
      void this.enqueue(async () => this.send(buildFecSpinDownRequest(CHANNEL)))
        .catch(() => this.calibration?.({ success: false }));
    });
  }
}
