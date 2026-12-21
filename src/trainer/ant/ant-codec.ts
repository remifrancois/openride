/**
 * ANT+ codec — message framing and FE-C (Fitness Equipment Control) data pages.
 *
 * Pure functions/classes with no transport dependency, so everything here is
 * unit-testable. The WebUSB transport lives in `ant-usb-driver.ts`.
 *
 * Framing: [SYNC=0xA4, length, msgId, ...payload(length bytes), checksum]
 * where checksum = XOR of every preceding byte (including SYNC).
 *
 * FE-C: device type 17, RF channel 57, period 8192 (4 Hz). Telemetry arrives as
 * broadcast data pages 16 (General FE) and 25 (Trainer specific); control is
 * sent as acknowledged data pages 48 (basic resistance), 49 (target power) and
 * 51 (track resistance = SIM).
 */

// ---- Message IDs -----------------------------------------------------------

export const SYNC = 0xa4;

export const MSG = {
  RESET_SYSTEM: 0x4a,
  SET_NETWORK_KEY: 0x46,
  ASSIGN_CHANNEL: 0x42,
  SET_CHANNEL_ID: 0x51,
  SET_CHANNEL_PERIOD: 0x43,
  SET_CHANNEL_RF_FREQ: 0x45,
  OPEN_CHANNEL: 0x4b,
  CLOSE_CHANNEL: 0x4c,
  UNASSIGN_CHANNEL: 0x41,
  BROADCAST_DATA: 0x4e,
  ACKNOWLEDGED_DATA: 0x4f,
  CHANNEL_RESPONSE: 0x40,
  STARTUP: 0x6f,
} as const;

/**
 * The ANT+ managed network key (public, published in every open-source ANT+
 * implementation; required to talk to ANT+ devices).
 */
export const ANT_PLUS_NETWORK_KEY = Uint8Array.of(0xb9, 0xa5, 0x21, 0xfb, 0xbd, 0x72, 0xc3, 0x45);

/** FE-C channel parameters. */
export const FEC = {
  DEVICE_TYPE: 17,
  RF_FREQUENCY: 57, // 2457 MHz
  CHANNEL_PERIOD: 8192, // ~4 Hz
} as const;

// ---- Framing ---------------------------------------------------------------

export function checksum(bytes: ArrayLike<number>): number {
  let x = 0;
  for (let i = 0; i < bytes.length; i++) x ^= bytes[i];
  return x & 0xff;
}

/** Frame an ANT message: sync + len + id + payload + XOR checksum. */
export function buildMessage(msgId: number, payload: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  out[0] = SYNC;
  out[1] = payload.length;
  out[2] = msgId;
  out.set(payload as Uint8Array, 3);
  out[out.length - 1] = checksum(out.subarray(0, out.length - 1));
  return out;
}

export interface AntMessage {
  msgId: number;
  payload: Uint8Array;
}

/**
 * Incremental frame parser. USB bulk reads can split/merge frames arbitrarily;
 * feed every chunk in and receive whole, checksum-verified messages out.
 * Corrupt frames are skipped by resyncing on the next SYNC byte.
 */
export class AntFrameParser {
  private buf: number[] = [];

  push(chunk: ArrayLike<number>): AntMessage[] {
    for (let i = 0; i < chunk.length; i++) this.buf.push(chunk[i]);
    const out: AntMessage[] = [];
    for (;;) {
      // Resync: drop garbage before the next SYNC byte.
      while (this.buf.length > 0 && this.buf[0] !== SYNC) this.buf.shift();
      if (this.buf.length < 4) break;
      const len = this.buf[1];
      const total = 4 + len;
      if (this.buf.length < total) break;
      const frame = this.buf.slice(0, total);
      this.buf.splice(0, total);
      if (checksum(frame.slice(0, total - 1)) === frame[total - 1]) {
        out.push({ msgId: frame[2], payload: Uint8Array.from(frame.slice(3, total - 1)) });
      }
      // On checksum failure the frame is dropped; loop resyncs automatically.
    }
    return out;
  }

  reset(): void {
    this.buf = [];
  }
}

// ---- Channel configuration builders -----------------------------------------

export function buildResetSystem(): Uint8Array {
  return buildMessage(MSG.RESET_SYSTEM, [0x00]);
}

export function buildSetNetworkKey(network = 0, key: Uint8Array = ANT_PLUS_NETWORK_KEY): Uint8Array {
  return buildMessage(MSG.SET_NETWORK_KEY, [network, ...key]);
}

/** Assign a bidirectional slave channel (type 0x00) on a network. */
export function buildAssignChannel(channel = 0, network = 0): Uint8Array {
  return buildMessage(MSG.ASSIGN_CHANNEL, [channel, 0x00, network]);
}

/** Channel ID: deviceNumber 0 = wildcard (pair with any FE-C device). */
export function buildSetChannelId(channel = 0, deviceNumber = 0, deviceType = FEC.DEVICE_TYPE): Uint8Array {
  return buildMessage(MSG.SET_CHANNEL_ID, [
    channel,
    deviceNumber & 0xff,
    (deviceNumber >> 8) & 0xff,
    deviceType,
    0x00, // transmission type: wildcard
  ]);
}

export function buildSetChannelPeriod(channel = 0, period = FEC.CHANNEL_PERIOD): Uint8Array {
  return buildMessage(MSG.SET_CHANNEL_PERIOD, [channel, period & 0xff, (period >> 8) & 0xff]);
}

export function buildSetChannelRfFreq(channel = 0, freq = FEC.RF_FREQUENCY): Uint8Array {
  return buildMessage(MSG.SET_CHANNEL_RF_FREQ, [channel, freq]);
}

export function buildOpenChannel(channel = 0): Uint8Array {
  return buildMessage(MSG.OPEN_CHANNEL, [channel]);
}

export function buildCloseChannel(channel = 0): Uint8Array {
  return buildMessage(MSG.CLOSE_CHANNEL, [channel]);
}

// ---- FE-C telemetry pages (broadcast data payload: [channel, page, b1..b7]) --

export interface FecGeneralData {
  page: 16;
  /** Elapsed time (s), rolls over at 64 s. */
  elapsedSec: number;
  /** Cumulative distance (m), rolls over at 256 m. */
  distanceM: number;
  /** Instantaneous speed (m/s). */
  speedMps?: number;
  heartRateBpm?: number;
}

export interface FecTrainerData {
  page: 25;
  cadenceRpm?: number;
  /** Instantaneous power (W). */
  powerW?: number;
}

export type FecPage = FecGeneralData | FecTrainerData;

/** Decode a broadcast-data payload ([channel, page16/25, ...]) or null. */
export function parseFecBroadcast(payload: Uint8Array): FecPage | null {
  if (payload.length < 9) return null;
  const page = payload[1];
  if (page === 16) {
    const rawSpeed = payload[5] | (payload[6] << 8); // 0.001 m/s
    return {
      page: 16,
      elapsedSec: payload[3] * 0.25,
      distanceM: payload[4],
      heartRateBpm: (payload[8] & 3) && payload[7] > 0 && payload[7] < 250 ? payload[7] : undefined,
      speedMps: rawSpeed === 0xffff ? undefined : rawSpeed / 1000,
    };
  }
  if (page === 25) {
    const cadence = payload[3]; // rpm, 0xFF invalid
    const power = payload[6] | ((payload[7] & 0x0f) << 8); // 12-bit W, 0xFFF invalid
    return {
      page: 25,
      cadenceRpm: cadence === 0xff ? undefined : cadence,
      powerW: power === 0x0fff ? undefined : power,
    };
  }
  return null;
}

// ---- FE-C control pages (sent as acknowledged data) -------------------------

/** Page 49 — Target Power (ERG). Power in 0.25 W units, uint16 LE. */
export function buildFecTargetPower(channel: number, watts: number): Uint8Array {
  const q = Math.max(0, Math.min(0xfffe, Math.round(watts * 4)));
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 0x31, 0xff, 0xff, 0xff, 0xff, 0xff, q & 0xff, (q >> 8) & 0xff,
  ]);
}

/**
 * Page 51 — Track Resistance (SIM). Grade is uint16 LE in 0.01% with a −200%
 * offset (so 0x4E20 = 0%); crr in 5×10⁻⁵ units.
 */
export function buildFecTrackResistance(channel: number, gradePercent: number, crr = 0.004): Uint8Array {
  const g = Math.max(0, Math.min(40000, Math.round((gradePercent + 200) / 0.01)));
  const c = Math.max(0, Math.min(0xfe, Math.round(crr / 0.00005)));
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 0x33, 0xff, 0xff, 0xff, 0xff, g & 0xff, (g >> 8) & 0xff, c,
  ]);
}

/** Page 48 — Basic Resistance: total resistance in 0.5% units (0–100%). */
export function buildFecBasicResistance(channel: number, resistancePercent: number): Uint8Array {
  const r = Math.max(0, Math.min(200, Math.round(resistancePercent * 2)));
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 0x30, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, r,
  ]);
}

/** Page 1 — Calibration request: spin-down. */
export function buildFecSpinDownRequest(channel: number): Uint8Array {
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 0x01, 0x80 /* spin-down calibration */, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff,
  ]);
}

export function buildRequestPage(channel: number, page: number): Uint8Array {
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 70, 0xff, 0xff, 0xff, 0xff, 1, page, 1,
  ]);
}

/** FE-C data page 55. Keep the trainer's default wheel diameter and gearing. */
export function buildFecUserConfiguration(channel: number, riderKg: number, bikeKg: number): Uint8Array {
  const rider = Math.max(0, Math.min(65534, Math.round(riderKg * 100)));
  const bike = Math.max(0, Math.min(1000, Math.round(bikeKg * 20)));
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 55, rider & 0xff, rider >> 8, 0xff, ((bike & 15) << 4) | 15, bike >> 4, 0xff, 0,
  ]);
}

export function buildFecWind(channel: number, cw: number, windMps: number): Uint8Array {
  return buildMessage(MSG.ACKNOWLEDGED_DATA, [
    channel, 50, 0xff, 0xff, 0xff, 0xff,
    Math.min(254, Math.max(0, Math.round(cw * 100))),
    Math.min(254, Math.max(0, Math.round(127 + windMps * 3.6))), 100,
  ]);
}

export function parseFecCalibration(payload: Uint8Array) {
  if (payload.length < 9 || payload[1] !== 1) return null;
  const time = payload[7] | (payload[8] << 8);
  return {
    success: Boolean(payload[2] & 0x80),
    spindownTimeMs: time === 0xffff ? undefined : time,
    temperatureC: payload[4] === 255 ? undefined : payload[4] * 0.5 - 25,
  };
}
