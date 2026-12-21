import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BleFtmsTrainer } from './ftms-device';
import { FtmsControl, FTMS_TIMEOUT_MS } from './ftms-control';
import {
  CHR_CONTROL_POINT, CHR_FITNESS_MACHINE_STATUS, CHR_FEATURE, CHR_INDOOR_BIKE,
  CHR_SUPPORTED_POWER_RANGE, CHR_SUPPORTED_RESISTANCE_RANGE,
} from './ftms-codec';

const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
const flush = () => vi.advanceTimersByTimeAsync(0);
const sim = { gradePercent: 70, crr: 0.004, cw: 0.51, windSpeedMps: 0, riderWeightKg: 75, bikeWeightKg: 8 };

class Characteristic extends EventTarget {
  value?: DataView;
  writes: number[][] = [];
  respond: ((opcode: number) => void) | undefined;
  constructor(readonly data = view()) { super(); }
  async startNotifications() { return this; }
  async readValue() { return this.data; }
  async writeValueWithResponse(command: Uint8Array) {
    this.writes.push(Array.from(command));
    this.respond?.(command[0]);
  }
  emit(...data: number[]) {
    this.value = view(...data);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

function trainerRig() {
  const bike = new Characteristic();
  const control = new Characteristic();
  const status = new Characteristic();
  const chars = new Map<number, Characteristic>([
    [CHR_FEATURE, new Characteristic(view(0x82, 0x40, 0, 0, 0x0c, 0xa0, 0, 0))],
    [CHR_SUPPORTED_POWER_RANGE, new Characteristic(view(50, 0, 0xf4, 1, 5, 0))],
    [CHR_SUPPORTED_RESISTANCE_RANGE, new Characteristic(view(0, 0, 0xe8, 3, 10, 0))],
    [CHR_INDOOR_BIKE, bike], [CHR_CONTROL_POINT, control], [CHR_FITNESS_MACHINE_STATUS, status],
  ]);
  const gatt = {
    connected: false,
    connect: vi.fn(async () => { gatt.connected = true; return gatt; }),
    disconnect: vi.fn(() => {
      gatt.connected = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    }),
    getPrimaryService: async () => ({
      async getCharacteristic(id: number) {
        const c = chars.get(id);
        if (!c) throw new Error('Unsupported characteristic');
        return c;
      },
    }),
  };
  const device = Object.assign(new EventTarget(), { name: 'Indoor bike', id: 'bt1', gatt });
  control.respond = opcode => control.emit(0x80, opcode, 1);
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => device } });
  return { trainer: new BleFtmsTrainer(), bike, control, status, chars, gatt };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('FTMS control point', () => {
  it('serialises GATT writes and ignores short, unrelated and mismatched indications', async () => {
    const chr = new Characteristic();
    const link = new FtmsControl(chr as unknown as BluetoothRemoteGATTCharacteristic);
    const start = link.request(Uint8Array.of(7), 'start');
    const load = link.request(Uint8Array.of(5, 10, 0), 'target');
    await flush();
    for (const data of [view(), view(0x80), view(0x80, 5, 1), view(1, 7, 1)]) link.indicate(data);
    await flush();
    expect(chr.writes).toEqual([[7]]);
    link.indicate(view(0x80, 7, 1));
    await start;
    await flush();
    expect(chr.writes).toHaveLength(2);
    link.indicate(view(0x80, 5, 3));
    await expect(load).rejects.toThrow('invalid parameter');
  });

  it('times out a lost response and never applies a stale queued target', async () => {
    const chr = new Characteristic();
    const link = new FtmsControl(chr as unknown as BluetoothRemoteGATTCharacteristic);
    const a = expect(link.request(Uint8Array.of(0x11), 'grade')).rejects.toThrow('did not confirm');
    const b = expect(link.request(Uint8Array.of(0x11), 'grade')).rejects.toThrow('unavailable');
    await vi.advanceTimersByTimeAsync(FTMS_TIMEOUT_MS + 1);
    link.indicate(view(0x80, 0x11, 1));
    await Promise.all([a, b]);
    expect(chr.writes).toHaveLength(1);
  });
});

describe('Bluetooth trainer', () => {
  it('requests control on pair and sends start only with the first target', async () => {
    const { trainer, control } = trainerRig();
    await trainer.connect();
    expect(control.writes).toEqual([[0]]);
    await trainer.setTargetPower(258);
    await trainer.setTargetPower(700);
    await trainer.setResistanceLevel(60);
    await trainer.setSimulation(sim);
    expect(control.writes.slice(1, 5)).toEqual([[7], [5, 4, 1], [5, 244, 1], [4, 88, 2]]);
    expect(view(...control.writes[5]).getInt16(3, true)).toBe(trainer.capabilities.maxGradePercent * 100);
    await trainer.release();
    await trainer.release();
    expect(control.writes.at(-1)).toEqual([8, 1]);
    await trainer.setTargetPower(220);
    expect(control.writes.slice(-2)).toEqual([[7], [5, 220, 0]]);
    await trainer.disconnect();
    expect(control.writes.at(-1)).toEqual([8, 1]);
    expect(trainer.status).toBe('idle');
  });

  it('drops queued loads and stops after an in-flight start', async () => {
    const { trainer, control } = trainerRig();
    await trainer.connect();
    control.respond = undefined;
    const power = trainer.setTargetPower(350);
    await flush();
    const backlog = [trainer.setTargetPower(400), trainer.setTargetPower(450)];
    const stop = trainer.release();
    control.emit(0x80, 7, 1);
    await flush();
    expect(control.writes).toEqual([[0], [7], [8, 1]]);
    control.emit(0x80, 8, 1);
    await Promise.all([power, ...backlog, stop]);
    await trainer.disconnect();
  });

  it('falls back to read-only telemetry after control denial, with no silent retries', async () => {
    const { trainer, control, bike } = trainerRig();
    control.respond = op => control.emit(0x80, op, 5);
    const onData = vi.fn();
    trainer.onTelemetry(onData);
    await trainer.connect();
    expect(trainer.controlIssue).toContain('denied');
    expect(trainer.capabilities.controllable).toBe(false);
    await trainer.setTargetPower(400);
    bike.emit(0x45); // truncated
    bike.emit(0x45, 0x02, 180, 0, 230, 0, 144);
    expect(onData).toHaveBeenCalledTimes(1);
    expect(onData.mock.calls[0][0]).toMatchObject({ power: 230, cadence: 90, heartRateBpm: 144 });
    expect(control.writes).toEqual([[0]]);
    await trainer.disconnect();
  });

  it('accepts a trainer without a control point and closes GATT on failed discovery', async () => {
    const { trainer, chars, gatt } = trainerRig();
    chars.delete(CHR_CONTROL_POINT);
    await trainer.connect();
    expect(trainer.capabilities.erg).toBe(false);
    await trainer.disconnect();
    chars.delete(CHR_INDOOR_BIKE);
    await expect(trainer.connect()).rejects.toThrow('Unsupported');
    expect(gatt.connected).toBe(false);
    expect(trainer.status).toBe('failed');
  });

  it('does not seize control after permission loss or follow a stale response', async () => {
    const { trainer, status, control } = trainerRig();
    const notice = vi.fn();
    trainer.onNotice(notice);
    await trainer.connect();
    await trainer.setSimulation(sim);
    status.emit(0xff);
    await trainer.setSimulation(sim);
    await flush();
    expect(notice.mock.calls[0][0].kind).toBe('control-lost');
    expect(trainer.capabilities.simulation).toBe(false);
    expect(control.writes.map(c => c[0])).toEqual([0, 7, 0x11]);
    await trainer.disconnect();
  });

  it('reconnects once without duplicate notifications, then respects intentional disconnect', async () => {
    const { trainer, gatt, bike } = trainerRig();
    await trainer.connect();
    const onData = vi.fn();
    trainer.onTelemetry(onData);
    gatt.disconnect();
    expect(trainer.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1100);
    expect(trainer.status).toBe('connected');
    bike.emit(0x41, 0, 200, 0);
    expect(onData).toHaveBeenCalledTimes(1);
    await trainer.disconnect();
    bike.emit(0x41, 0, 200, 0);
    await vi.advanceTimersByTimeAsync(15000);
    expect(gatt.connect).toHaveBeenCalledTimes(2);
    expect(onData).toHaveBeenCalledTimes(1);
  });

  it('distinguishes spindown acknowledgement from confirmed completion', async () => {
    const { trainer, status } = trainerRig();
    await trainer.connect();
    const done = vi.fn();
    const calibration = trainer.calibrate().then(done);
    await flush();
    status.emit(0x14, 4);
    expect(done).not.toHaveBeenCalled();
    status.emit(0x14, 2);
    await calibration;
    expect(done).toHaveBeenCalledWith({ success: true });
    const another = trainer.calibrate();
    await flush();
    await trainer.disconnect();
    await expect(another).resolves.toEqual({ success: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
