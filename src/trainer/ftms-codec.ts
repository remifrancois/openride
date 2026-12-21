/**
 * FTMS codec — reference implementation (task T2 from doc 1).
 *
 * Fitness Machine Service (0x1826). All multi-byte fields are little-endian.
 * Ported and typed from core/ftms-web-bluetooth-prototype.html so it can be unit
 * tested in isolation, with no dependency on Web Bluetooth.
 */

/** GATT UUIDs (16-bit). */
export const FTMS_SERVICE = 0x1826;
export const CHR_INDOOR_BIKE = 0x2ad2; // notify: telemetry
export const CHR_CONTROL_POINT = 0x2ad9; // write + indicate: control
export const CHR_FEATURE = 0x2acc; // read: capabilities
export const CHR_SUPPORTED_RESISTANCE_RANGE = 0x2ad6; // read: min/max/increment
export const CHR_SUPPORTED_POWER_RANGE = 0x2ad8; // read: min/max/increment (W)
export const CHR_FITNESS_MACHINE_STATUS = 0x2ada; // notify: status

/** Fully-decoded Indoor Bike Data (0x2AD2). All optional fields per the flags. */
export interface IndoorBikeData {
  speedKmh?: number;
  avgSpeedKmh?: number;
  cadenceRpm?: number;
  avgCadenceRpm?: number;
  totalDistanceM?: number;
  resistanceLevel?: number;
  powerW?: number;
  avgPowerW?: number;
  totalEnergyKcal?: number;
  energyPerHourKcal?: number;
  energyPerMinKcal?: number;
  heartRateBpm?: number;
  metabolicEquivalent?: number;
  elapsedTimeSec?: number;
  remainingTimeSec?: number;
}

/**
 * Decode an Indoor Bike Data notification (0x2AD2) — ALL fields.
 *
 * PITFALL: flag bit 0 is "More Data". Instantaneous speed is present when
 * bit 0 == 0 (i.e. the field is *absent* when the flag is set).
 */
export function parseIndoorBikeData(dataView: DataView): IndoorBikeData {
  if (dataView.byteLength < 2) throw new RangeError('Incomplete Indoor Bike Data flags');
  let o = 0;
  const flags = dataView.getUint16(o, true);
  o += 2;
  const out: IndoorBikeData = {};
  const u16 = () => {
    const v = dataView.getUint16(o, true);
    o += 2;
    return v;
  };
  const s16 = () => {
    const v = dataView.getInt16(o, true);
    o += 2;
    return v;
  };
  const u24 = () => {
    const v = dataView.getUint8(o) | (dataView.getUint8(o + 1) << 8) | (dataView.getUint8(o + 2) << 16);
    o += 3;
    return v;
  };
  const u8 = () => {
    const v = dataView.getUint8(o);
    o += 1;
    return v;
  };

  if ((flags & 0x0001) === 0) out.speedKmh = u16() * 0.01; // bit0==0 → present
  if (flags & 0x0002) out.avgSpeedKmh = u16() * 0.01;
  if (flags & 0x0004) out.cadenceRpm = u16() * 0.5;
  if (flags & 0x0008) out.avgCadenceRpm = u16() * 0.5;
  if (flags & 0x0010) out.totalDistanceM = u24();
  if (flags & 0x0020) out.resistanceLevel = s16();
  if (flags & 0x0040) out.powerW = s16();
  if (flags & 0x0080) out.avgPowerW = s16();
  if (flags & 0x0100) {
    out.totalEnergyKcal = u16(); // FTMS Expended Energy is in kcal
    out.energyPerHourKcal = u16();
    out.energyPerMinKcal = u8();
  }
  if (flags & 0x0200) out.heartRateBpm = u8();
  if (flags & 0x0400) out.metabolicEquivalent = u8() * 0.1;
  if (flags & 0x0800) out.elapsedTimeSec = u16();
  if (flags & 0x1000) out.remainingTimeSec = u16();
  return out;
}

export interface FtmsFeatures {
  cadence: boolean;
  power: boolean;
  resistanceSupported: boolean; // Fitness Machine Feature: resistance level supported
  powerMeasurement: boolean;
  ergTarget: boolean;
  simTarget: boolean;
  spinDown: boolean;
  resistanceTarget: boolean; // Target Setting Feature: resistance target setting
}

/** Decode the Fitness Machine Feature characteristic (0x2ACC). */
export function parseFeature(dataView: DataView): FtmsFeatures {
  const f = dataView.getUint32(0, true); // Fitness Machine Features
  const t = dataView.getUint32(4, true); // Target Setting Features
  return {
    cadence: !!(f & 0x00000002),
    power: !!(f & 0x00004000),
    resistanceSupported: !!(f & 0x00000080), // Resistance Level Supported
    powerMeasurement: !!(f & 0x00004000),
    ergTarget: !!(t & 0x00000008), // Power Target Setting
    resistanceTarget: !!(t & 0x00000004), // Resistance Target Setting
    spinDown: !!(t & 0x00008000),
    simTarget: !!(t & 0x00002000), // Indoor Bike Simulation Parameters
  };
}

export interface SupportedRange {
  min: number;
  max: number;
  increment: number;
}

/** Supported Resistance Level Range (0x2AD6): sint16 min/max, uint16 increment, ×0.1. */
export function parseSupportedResistanceRange(dv: DataView): SupportedRange {
  return {
    min: dv.getInt16(0, true) * 0.1,
    max: dv.getInt16(2, true) * 0.1,
    increment: dv.getUint16(4, true) * 0.1,
  };
}

/** Supported Power Range (0x2AD8): sint16 min/max (W), uint16 increment (W). */
export function parseSupportedPowerRange(dv: DataView): SupportedRange {
  return {
    min: dv.getInt16(0, true),
    max: dv.getInt16(2, true),
    increment: dv.getUint16(4, true),
  };
}

// ---- Control Point command builders (0x2AD9) ----

export function buildRequestControl(): Uint8Array {
  return Uint8Array.of(0x00);
}

export function buildStart(): Uint8Array {
  return Uint8Array.of(0x07);
}

export function buildStop(): Uint8Array {
  return Uint8Array.of(0x08, 0x01); // 0x01 = stop
}

/** ERG: set target power in watts (sint16 LE). */
export function buildSetErg(watts: number): Uint8Array {
  const w = Math.min(32767, Math.max(0, Math.round(watts)));
  return Uint8Array.of(0x05, w & 0xff, (w >> 8) & 0xff);
}

/**
 * Set Target Resistance Level (0x04) — "strength on the wheel".
 * Value is sint16 in units of 0.1 (so level 5.0 → raw 50). Some firmwares use a
 * single byte; the sint16 form is the current FTMS spec and widely accepted.
 */
export function buildSetResistance(level: number): Uint8Array {
  const raw = signed16(level * 10);
  const buf = new ArrayBuffer(3);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x04);
  dv.setInt16(1, raw, true);
  return new Uint8Array(buf);
}

/**
 * SIM: Set Indoor Bike Simulation Parameters (0x11).
 * Layout: opcode, windSpeed(sint16, 0.001 m/s), grade(sint16, 0.01%),
 * crr(uint8, 0.0001), cw(uint8, 0.01 kg/m).
 */
export function buildSetSim(
  gradePercent: number,
  crr = 0.004,
  cw = 0.51,
  windMps = 0,
): Uint8Array {
  const buf = new ArrayBuffer(7);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x11);
  dv.setInt16(1, signed16(windMps * 1000), true); // 0.001 m/s
  dv.setInt16(3, signed16(gradePercent * 100), true); // 0.01 %
  dv.setUint8(5, clampByte(Math.round(crr / 0.0001))); // 0.0001
  dv.setUint8(6, clampByte(Math.round(cw / 0.01))); // 0.01 kg/m
  return new Uint8Array(buf);
}

function signed16(value: number): number {
  return Math.max(-32768, Math.min(32767, Math.round(value)));
}

/** Clamp and round relative to the device's declared minimum. */
export function fitRange(value: number, range: SupportedRange): number {
  if (!Number.isFinite(value)) throw new Error('Invalid trainer target.');
  const { min, max, increment } = range;
  if (![min, max, increment].every(Number.isFinite) || increment <= 0 || max < min) {
    throw new Error('Invalid trainer range.');
  }
  const steps = Math.max(0, Math.min(Math.floor((max - min) / increment + 1e-8), Math.round((value - min) / increment)));
  return Math.round((min + steps * increment) * 1000) / 1000;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, v));
}

export interface ControlPointResponse {
  isResponse: boolean;
  resultCode: number;
  requestOp: number;
  success: boolean;
}

/** Parse a Control Point indication: [0x80, requestOp, resultCode]. */
export function parseControlPointResponse(dataView: DataView): ControlPointResponse {
  const isResponse = dataView.byteLength >= 3 && dataView.getUint8(0) === 0x80;
  return {
    isResponse,
    resultCode: isResponse ? dataView.getUint8(2) : 0,
    requestOp: dataView.byteLength > 1 ? dataView.getUint8(1) : 0,
    success: isResponse && dataView.byteLength > 2 && dataView.getUint8(2) === 0x01,
  };
}

// ---- Fitness Machine Status (0x2ADA) ----

export type MachineStatusEvent =
  | 'reset'
  | 'stopped-by-user'
  | 'paused-by-user'
  | 'stopped-safety-key'
  | 'started-by-user'
  | 'target-resistance-changed'
  | 'target-power-changed'
  | 'sim-params-changed'
  | 'spin-down-status'
  | 'control-permission-lost'
  | 'unknown';

export interface MachineStatus {
  event: MachineStatusEvent;
  /** Raw op code for diagnostics. */
  opCode: number;
  /** New target value when the event carries one (resistance level or watts). */
  targetValue?: number;
  /** Spin-down sub-status when event === 'spin-down-status'. */
  spinDown?: 'requested' | 'success' | 'error' | 'stop-pedaling';
}

/**
 * Decode a Fitness Machine Status notification (0x2ADA). Lets the app react
 * when the trainer is stopped from its own controls or another app takes over
 * control (op 0xFF: Control Permission Lost).
 */
export function parseMachineStatus(dv: DataView): MachineStatus {
  const op = dv.getUint8(0);
  switch (op) {
    case 0x01:
      return { event: 'reset', opCode: op };
    case 0x02:
      return { event: dv.byteLength > 1 && dv.getUint8(1) === 0x02 ? 'paused-by-user' : 'stopped-by-user', opCode: op };
    case 0x03:
      return { event: 'stopped-safety-key', opCode: op };
    case 0x04:
      return { event: 'started-by-user', opCode: op };
    case 0x07:
      return {
        event: 'target-resistance-changed',
        opCode: op,
        targetValue: dv.byteLength >= 3 ? dv.getInt16(1, true) * 0.1 :
          dv.byteLength === 2 ? dv.getUint8(1) * 0.1 : undefined,
      };
    case 0x08:
      return {
        event: 'target-power-changed',
        opCode: op,
        targetValue: dv.byteLength > 2 ? dv.getInt16(1, true) : undefined,
      };
    case 0x12:
      return { event: 'sim-params-changed', opCode: op };
    case 0x14: {
      const sub = dv.byteLength > 1 ? dv.getUint8(1) : 0;
      const spinDown =
        sub === 0x01 ? 'requested' : sub === 0x02 ? 'success' : sub === 0x03 ? 'error' : sub === 0x04 ? 'stop-pedaling' : undefined;
      return { event: 'spin-down-status', opCode: op, spinDown };
    }
    case 0xff:
      return { event: 'control-permission-lost', opCode: op };
    default:
      return { event: 'unknown', opCode: op };
  }
}

/**
 * Spin Down Control (op 0x13): 0x01 = start, 0x02 = ignore/cancel. The trainer
 * answers with a control-point response that carries the target spin-down
 * speeds, then reports progress via Machine Status op 0x14.
 */
export function buildSpinDownControl(start = true): Uint8Array {
  return Uint8Array.of(0x13, start ? 0x01 : 0x02);
}

/**
 * A control-point response to Spin Down Control carries target speed low/high
 * (km/h ×0.01) after the 3 response-header bytes, when provided.
 */
export function parseSpinDownResponse(dv: DataView): { targetSpeedLowKmh?: number; targetSpeedHighKmh?: number } {
  if (dv.byteLength < 7) return {};
  return {
    targetSpeedLowKmh: dv.getUint16(3, true) * 0.01,
    targetSpeedHighKmh: dv.getUint16(5, true) * 0.01,
  };
}
