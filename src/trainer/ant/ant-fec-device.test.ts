import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AntFecTrainer } from './ant-fec-device';
import { AntUsbStick } from './ant-usb-driver';
import { MSG, type AntMessage, buildFecUserConfiguration, buildFecWind } from './ant-codec';

class Stick extends AntUsbStick {
  openNow = false;
  sent: Uint8Array[] = [];
  failNext = false;
  rejectCommand = 0;
  capabilityBits = 7;
  handlers = new Set<(m: AntMessage) => void>();
  get connected() { return this.openNow; }
  async open() { this.openNow = true; }
  async close() { this.openNow = false; }
  onMessage(cb: (m: AntMessage) => void) {
    this.handlers.add(cb);
    return () => this.handlers.delete(cb);
  }
  emit(msgId: number, ...payload: number[]) {
    for (const handler of [...this.handlers]) handler({ msgId, payload: Uint8Array.from(payload) });
  }
  async send(frame: Uint8Array) {
    this.sent.push(frame);
    const id = frame[2];
    if (id === MSG.RESET_SYSTEM) return this.emit(MSG.STARTUP, 0x20);
    if (id === MSG.ACKNOWLEDGED_DATA) {
      this.emit(MSG.CHANNEL_RESPONSE, 0, 1, this.failNext ? 6 : 5);
      this.failNext = false;
      if (frame[4] === 70) this.emit(MSG.BROADCAST_DATA, 0, 54, 255, 255, 255, 255, 0, 0, this.capabilityBits);
      return;
    }
    this.emit(MSG.CHANNEL_RESPONSE, 0, id, this.rejectCommand === id ? 21 : 0);
    if (id === MSG.OPEN_CHANNEL) setTimeout(() => this.emit(MSG.BROADCAST_DATA, 0, 25, 1, 84, 0, 0, 200, 0, 0), 1);
  }
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function pair(flags = 7) {
  const stick = new Stick();
  stick.capabilityBits = flags;
  const device = new AntFecTrainer(stick);
  const pending = device.connect();
  await vi.advanceTimersByTimeAsync(10);
  await pending;
  return { device, stick };
}

describe('ANT+ trainer transport', () => {
  it('uses the advertised modes and reacts to a failed radio transmission', async () => {
    const { device, stick } = await pair(2);
    expect(device.capabilities).toMatchObject({ erg: true, simulation: false, resistance: false });
    stick.failNext = true;
    await expect(device.setTargetPower(180)).rejects.toThrow('radio');
    await device.release();
    expect(stick.sent.at(-1)?.slice(10, 12)).toEqual(Uint8Array.of(0, 0));
    await device.disconnect();
    expect(stick.handlers.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes the stick on channel setup error and detects a silent broadcast link', async () => {
    const bad = new Stick();
    bad.rejectCommand = MSG.ASSIGN_CHANNEL;
    await expect(new AntFecTrainer(bad).connect()).rejects.toThrow('rejected');
    expect(bad.connected).toBe(false);
    const { device, stick } = await pair();
    await vi.advanceTimersByTimeAsync(6500);
    expect(device.status).toBe('failed');
    expect(stick.connected).toBe(false);
  });

  it('uses the trainer calibration result and never claims success on send', async () => {
    const { device, stick } = await pair();
    const done = vi.fn();
    const pending = device.calibrate().then(done);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).not.toHaveBeenCalled();
    stick.emit(MSG.BROADCAST_DATA, 0, 1, 0x80, 0, 100, 255, 255, 0x40, 0x1f);
    await pending;
    expect(done).toHaveBeenCalledWith({ success: true, spindownTimeMs: 8000, temperatureC: 25 });
    await device.disconnect();
  });

  it('sends rider and wind parameters before the first grade and neutralises on release', async () => {
    const { device, stick } = await pair();
    const sim = { riderWeightKg: 75, bikeWeightKg: 8, windSpeedMps: 0, crr: 0.004, cw: 0.51, gradePercent: 6.5 };
    await device.setSimulation(sim);
    await device.setSimulation(sim);
    expect(stick.sent.slice(-4).map(f => f[4])).toEqual([55, 50, 51, 51]);
    expect(Array.from(buildFecUserConfiguration(0, 75, 8).slice(5, 10))).toEqual([76, 29, 255, 15, 10]);
    expect(Array.from(buildFecWind(0, 0.51, 0).slice(9, 12))).toEqual([51, 127, 100]);
    await device.disconnect();
    expect(stick.sent.at(-2)?.[4]).toBe(48);
    expect(stick.sent.at(-2)?.[11]).toBe(0);
  });
});
