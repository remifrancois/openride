import { describe, it, expect } from 'vitest';
import {
  parseCyclingPowerMeasurement,
  parseHeartRateMeasurement,
  parseCscMeasurement,
  RevolutionCadence,
  RevolutionSpeed,
} from './codecs';

function dv(bytes: number[]): DataView {
  return new DataView(Uint8Array.from(bytes).buffer);
}

describe('parseCyclingPowerMeasurement (0x2A63)', () => {
  it('reads instantaneous power with no optional fields', () => {
    // flags=0x0000, power=250 (0x00FA)
    const m = parseCyclingPowerMeasurement(dv([0x00, 0x00, 0xfa, 0x00]));
    expect(m.powerW).toBe(250);
    expect(m.cumulativeCrankRevs).toBeUndefined();
  });

  it('reads negative power (coasting)', () => {
    const m = parseCyclingPowerMeasurement(dv([0x00, 0x00, 0xf6, 0xff])); // -10
    expect(m.powerW).toBe(-10);
  });

  it('reads crank revolution data when the flag is set', () => {
    // flags=0x0020 (crank data), power=200, crankRevs=100, lastCrankEvt=2048
    const m = parseCyclingPowerMeasurement(dv([0x20, 0x00, 0xc8, 0x00, 0x64, 0x00, 0x00, 0x08]));
    expect(m.powerW).toBe(200);
    expect(m.cumulativeCrankRevs).toBe(100);
    expect(m.lastCrankEventTime).toBe(2048);
  });

  it('skips pedal balance + torque before crank data (correct offset)', () => {
    // flags = 0x0025 = bit0(balance)+bit2(torque)+bit5(crank)
    // power=180, balance(1B)=50, torque(2B)=0x0102, crankRevs=10, evt=1024
    const m = parseCyclingPowerMeasurement(
      dv([0x25, 0x00, 0xb4, 0x00, 0x32, 0x02, 0x01, 0x0a, 0x00, 0x00, 0x04]),
    );
    expect(m.powerW).toBe(180);
    expect(m.cumulativeCrankRevs).toBe(10);
    expect(m.lastCrankEventTime).toBe(1024);
  });
});

describe('parseHeartRateMeasurement (0x2A37)', () => {
  it('reads 8-bit HR', () => {
    expect(parseHeartRateMeasurement(dv([0x00, 72])).heartRateBpm).toBe(72);
  });
  it('reads 16-bit HR when flag bit0 set', () => {
    expect(parseHeartRateMeasurement(dv([0x01, 0x2c, 0x01])).heartRateBpm).toBe(300);
  });
});

describe('parseCscMeasurement (0x2A5B)', () => {
  it('reads crank data', () => {
    // flags=0x02 (crank), crankRevs=200, evt=1024
    const m = parseCscMeasurement(dv([0x02, 0xc8, 0x00, 0x00, 0x04]));
    expect(m.cumulativeCrankRevs).toBe(200);
    expect(m.lastCrankEventTime).toBe(1024);
  });
  it('reads wheel + crank data with correct offsets', () => {
    // flags=0x03, wheelRevs=1000(uint32), wheelEvt=512, crankRevs=50, crankEvt=2048
    const m = parseCscMeasurement(
      dv([0x03, 0xe8, 0x03, 0x00, 0x00, 0x00, 0x02, 0x32, 0x00, 0x00, 0x08]),
    );
    expect(m.cumulativeWheelRevs).toBe(1000);
    expect(m.lastWheelEventTime).toBe(512);
    expect(m.cumulativeCrankRevs).toBe(50);
    expect(m.lastCrankEventTime).toBe(2048);
  });
});

describe('RevolutionCadence', () => {
  it('returns null on the first sample', () => {
    const c = new RevolutionCadence(1024);
    expect(c.update(100, 1024)).toBeNull();
  });

  it('computes ~90 rpm from a 1.5-rev-per-second pace', () => {
    const c = new RevolutionCadence(1024);
    c.update(0, 0);
    // 90 rpm = 1.5 rev/s → after 1 s (1024 units): +1.5 revs
    const rpm = c.update(1.5, 1024);
    expect(rpm).toBeCloseTo(90, 5);
  });

  it('handles 16-bit time wraparound', () => {
    const c = new RevolutionCadence(1024);
    c.update(10, 65000);
    // time wraps: 65000 -> 488 means dt = (488 + 65536) - 65000 = 1024 (1 s); +1 rev → 60 rpm
    const rpm = c.update(11, 488);
    expect(rpm).toBeCloseTo(60, 5);
  });
});

describe('RevolutionSpeed', () => {
  it('computes speed from wheel revolutions', () => {
    const s = new RevolutionSpeed(2.0, 1024);
    s.update(0, 0);
    // 1 rev in 1 s with 2 m circumference → 2 m/s
    expect(s.update(1, 1024)).toBeCloseTo(2, 5);
  });
});
