import { describe, it, expect } from 'vitest';
import {
  parseIndoorBikeData,
  parseFeature,
  fitRange,
  parseSupportedResistanceRange,
  parseSupportedPowerRange,
  buildSetErg,
  buildSetSim,
  buildSetResistance,
  buildStop,
  buildStart,
  buildRequestControl,
  parseControlPointResponse,
  parseMachineStatus,
  buildSpinDownControl,
  parseSpinDownResponse,
} from './ftms-codec';

function dv(bytes: number[]): DataView {
  return new DataView(Uint8Array.from(bytes).buffer);
}

describe('parseIndoorBikeData', () => {
  it('decodes speed when bit0 (more data) is clear', () => {
    // flags=0x0000 -> speed present; speed=2500 *0.01 = 25 km/h
    const d = parseIndoorBikeData(dv([0x00, 0x00, 0xc4, 0x09]));
    expect(d.speedKmh).toBeCloseTo(25, 5);
    expect(d.powerW).toBeUndefined();
  });

  it('omits speed when bit0 (more data) is set', () => {
    // flags=0x0001 -> speed absent
    const d = parseIndoorBikeData(dv([0x01, 0x00]));
    expect(d.speedKmh).toBeUndefined();
  });

  it('decodes cadence (0.5 rpm resolution)', () => {
    // flags=0x0004 (cadence, speed absent because bit0 clear? bit0=0 means speed present)
    // Use flags=0x0005: bit0 set (no speed) + bit2 set (cadence). cadence=180 *0.5 = 90 rpm
    const d = parseIndoorBikeData(dv([0x05, 0x00, 0xb4, 0x00]));
    expect(d.speedKmh).toBeUndefined();
    expect(d.cadenceRpm).toBeCloseTo(90, 5);
  });

  it('decodes power (sint16) with cadence and no speed', () => {
    // flags = 0x0045 = bit0(no speed) + bit2(cadence) + bit6(power)
    // cadence raw=170 ->85rpm ; power=220W
    const d = parseIndoorBikeData(dv([0x45, 0x00, 0xaa, 0x00, 0xdc, 0x00]));
    expect(d.cadenceRpm).toBeCloseTo(85, 5);
    expect(d.powerW).toBe(220);
  });

  it('decodes negative power (descent / coasting) as signed', () => {
    // flags=0x0041 = bit0(no speed) + bit6(power). power = -30W
    const d = parseIndoorBikeData(dv([0x41, 0x00, 0xe2, 0xff]));
    expect(d.powerW).toBe(-30);
  });

  it('decodes the full field set (distance, resistance, energy, HR, time)', () => {
    // flags bits: speed(present, bit0=0) + distance(0x10) + resistance(0x20) +
    // power(0x40) + energy(0x100) + hr(0x200) + elapsed(0x800)
    // = 0x0B70
    const bytes = [
      0x70, 0x0b, // flags
      0xc4, 0x09, // speed 2500 -> 25.00 km/h
      0xe8, 0x03, 0x00, // total distance uint24 = 1000 m
      0x32, 0x00, // resistance = 50
      0xc8, 0x00, // power = 200 W
      0x2c, 0x01, 0x00, 0x00, 0x00, // energy: total=300 kcal, perHour=0, perMin=0
      0x8c, // hr = 140
      0x1e, 0x00, // elapsed = 30 s
    ];
    const d = parseIndoorBikeData(dv(bytes));
    expect(d.speedKmh).toBeCloseTo(25, 5);
    expect(d.totalDistanceM).toBe(1000);
    expect(d.resistanceLevel).toBe(50);
    expect(d.powerW).toBe(200);
    expect(d.totalEnergyKcal).toBe(300);
    expect(d.heartRateBpm).toBe(140);
    expect(d.elapsedTimeSec).toBe(30);
  });
});

describe('parseFeature — resistance capability', () => {
  it('detects resistance level supported + resistance target setting', () => {
    // Fitness features: resistance(bit 7) ; Target features: resistanceTarget(0x4)
    const view = dv([0x80, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]);
    const caps = parseFeature(view);
    expect(caps.resistanceSupported).toBe(true);
    expect(caps.resistanceTarget).toBe(true);
  });
});

describe('supported range parsers', () => {
  it('uses the resistance and spin-down feature bits independently of heart rate', () => {
    const features = parseFeature(dv([0, 0x04, 0, 0, 0, 0x80, 0, 0]));
    expect(features.resistanceSupported).toBe(false);
    expect(features.spinDown).toBe(true);
    expect(parseMachineStatus(dv([7, 0xf4, 1])).targetValue).toBeCloseTo(50);
    expect(parseMachineStatus(dv([0x14, 255])).spinDown).toBeUndefined();
    expect(parseControlPointResponse(dv([])).isResponse).toBe(false);
  });

  it('keeps target rounding within the advertised grid', () => {
    const range = { min: 10, max: 98, increment: 5 };
    expect(fitRange(42.8, range)).toBe(45);
    expect(fitRange(-4, range)).toBe(10);
    expect(fitRange(140, range)).toBe(95);
    expect(() => fitRange(NaN, range)).toThrow();
  });

  it('parses resistance range (×0.1)', () => {
    // min=0, max=1000(->100.0), inc=10(->1.0)
    const r = parseSupportedResistanceRange(dv([0x00, 0x00, 0xe8, 0x03, 0x0a, 0x00]));
    expect(r.min).toBeCloseTo(0, 5);
    expect(r.max).toBeCloseTo(100, 5);
    expect(r.increment).toBeCloseTo(1, 5);
  });
  it('parses power range (W)', () => {
    // min=0, max=2000, inc=1
    const r = parseSupportedPowerRange(dv([0x00, 0x00, 0xd0, 0x07, 0x01, 0x00]));
    expect(r.min).toBe(0);
    expect(r.max).toBe(2000);
    expect(r.increment).toBe(1);
  });
});

describe('buildSetResistance', () => {
  it('encodes the resistance level as sint16 ×0.1', () => {
    const cmd = buildSetResistance(5); // level 5.0 → raw 50
    expect(cmd[0]).toBe(0x04);
    const view = new DataView(cmd.buffer);
    expect(view.getInt16(1, true)).toBe(50);
  });
});

describe('parseFeature', () => {
  it('decodes power/cadence/erg/sim capability bits', () => {
    // Fitness features: power(0x4000)+cadence(0x2) = 0x4002
    // Target features: erg(0x8)+sim(0x2000) = 0x2008
    const view = dv([0x02, 0x40, 0x00, 0x00, 0x08, 0x20, 0x00, 0x00]);
    const caps = parseFeature(view);
    expect(caps.power).toBe(true);
    expect(caps.cadence).toBe(true);
    expect(caps.ergTarget).toBe(true);
    expect(caps.simTarget).toBe(true);
  });

  it('reports absent capabilities', () => {
    const caps = parseFeature(dv([0, 0, 0, 0, 0, 0, 0, 0]));
    expect(caps.power).toBe(false);
    expect(caps.simTarget).toBe(false);
  });
});

describe('control point builders', () => {
  it('builds request control / start / stop', () => {
    expect(Array.from(buildRequestControl())).toEqual([0x00]);
    expect(Array.from(buildStart())).toEqual([0x07]);
    expect(Array.from(buildStop())).toEqual([0x08, 0x01]);
  });

  it('builds ERG target as sint16 LE, clamped to >= 0', () => {
    expect(Array.from(buildSetErg(300))).toEqual([0x05, 0x2c, 0x01]); // 300 = 0x012c
    expect(Array.from(buildSetErg(-50))).toEqual([0x05, 0x00, 0x00]);
  });

  it('builds SIM params with correct scaling', () => {
    const cmd = buildSetSim(5, 0.004, 0.51, 0);
    expect(cmd[0]).toBe(0x11);
    const view = new DataView(cmd.buffer);
    expect(view.getInt16(1, true)).toBe(0); // wind 0
    expect(view.getInt16(3, true)).toBe(500); // 5% * 100
    expect(view.getUint8(5)).toBe(40); // crr 0.004 / 0.0001
    expect(view.getUint8(6)).toBe(51); // cw 0.51 / 0.01
  });

  it('encodes negative grade for descents', () => {
    const cmd = buildSetSim(-6.5);
    const view = new DataView(cmd.buffer);
    expect(view.getInt16(3, true)).toBe(-650);
  });
});

describe('parseControlPointResponse', () => {
  it('detects success', () => {
    const r = parseControlPointResponse(dv([0x80, 0x11, 0x01]));
    expect(r.isResponse).toBe(true);
    expect(r.requestOp).toBe(0x11);
    expect(r.success).toBe(true);
  });
  it('detects failure', () => {
    const r = parseControlPointResponse(dv([0x80, 0x11, 0x02]));
    expect(r.success).toBe(false);
  });
});


describe('parseMachineStatus (0x2ADA)', () => {
  it('decodes start / stop / pause events', () => {
    expect(parseMachineStatus(dv([0x04])).event).toBe('started-by-user');
    expect(parseMachineStatus(dv([0x02, 0x01])).event).toBe('stopped-by-user');
    expect(parseMachineStatus(dv([0x02, 0x02])).event).toBe('paused-by-user');
    expect(parseMachineStatus(dv([0x01])).event).toBe('reset');
  });

  it('decodes target changes with their values', () => {
    const res = parseMachineStatus(dv([0x07, 50])); // resistance ×0.1
    expect(res.event).toBe('target-resistance-changed');
    expect(res.targetValue).toBeCloseTo(5.0, 5);
    const pwr = parseMachineStatus(dv([0x08, 0x2c, 0x01])); // 300 W LE
    expect(pwr.event).toBe('target-power-changed');
    expect(pwr.targetValue).toBe(300);
  });

  it('decodes control-permission loss and unknown ops', () => {
    expect(parseMachineStatus(dv([0xff])).event).toBe('control-permission-lost');
    const unk = parseMachineStatus(dv([0x55]));
    expect(unk.event).toBe('unknown');
    expect(unk.opCode).toBe(0x55);
  });
});

describe('spindown calibration codec', () => {
  it('builds Spin Down Control (0x13) start/ignore', () => {
    expect(Array.from(buildSpinDownControl(true))).toEqual([0x13, 0x01]);
    expect(Array.from(buildSpinDownControl(false))).toEqual([0x13, 0x02]);
  });

  it('parses spin-down target speeds from a control response', () => {
    // [0x80, 0x13, 0x01, lowLSB, lowMSB, highLSB, highMSB] — speeds ×0.01 km/h
    const resp = parseSpinDownResponse(dv([0x80, 0x13, 0x01, 0xa4, 0x0f, 0xd0, 0x11]));
    expect(resp.targetSpeedLowKmh).toBeCloseTo(40.04, 2);
    expect(resp.targetSpeedHighKmh).toBeCloseTo(45.6, 2);
  });

  it('parses machine-status spin-down progress (op 0x14)', () => {
    expect(parseMachineStatus(dv([0x14, 0x01])).spinDown).toBe('requested');
    expect(parseMachineStatus(dv([0x14, 0x02])).spinDown).toBe('success');
    expect(parseMachineStatus(dv([0x14, 0x03])).spinDown).toBe('error');
  });
});
