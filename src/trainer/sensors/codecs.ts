/**
 * BLE sensor codecs (pure) — standard GATT characteristics used by power meters,
 * heart-rate monitors and speed/cadence sensors. All little-endian.
 *
 *  - Cycling Power Measurement   0x2A63 (service CPS 0x1818)
 *  - Heart Rate Measurement      0x2A37 (service HRS 0x180D)
 *  - CSC Measurement             0x2A5B (service CSC 0x1816)
 */

// GATT UUIDs (16-bit)
export const CPS_SERVICE = 0x1818;
export const CHR_CYCLING_POWER_MEASUREMENT = 0x2a63;
export const HRS_SERVICE = 0x180d;
export const CHR_HEART_RATE_MEASUREMENT = 0x2a37;
export const CSC_SERVICE = 0x1816;
export const CHR_CSC_MEASUREMENT = 0x2a5b;

export interface CyclingPowerMeasurement {
  powerW: number;
  cumulativeCrankRevs?: number;
  lastCrankEventTime?: number; // 1/1024 s units
  cumulativeWheelRevs?: number;
  lastWheelEventTime?: number; // 1/2048 s units
}

/** Cycling Power Measurement (0x2A63). Instantaneous power is always present. */
export function parseCyclingPowerMeasurement(dv: DataView): CyclingPowerMeasurement {
  const flags = dv.getUint16(0, true);
  let o = 2;
  const powerW = dv.getInt16(o, true);
  o += 2;

  const out: CyclingPowerMeasurement = { powerW };

  if (flags & 0x0001) o += 1; // Pedal Power Balance (uint8)
  if (flags & 0x0004) o += 2; // Accumulated Torque (uint16)
  if (flags & 0x0010) {
    // Wheel Revolution Data
    out.cumulativeWheelRevs = dv.getUint32(o, true);
    o += 4;
    out.lastWheelEventTime = dv.getUint16(o, true);
    o += 2;
  }
  if (flags & 0x0020) {
    // Crank Revolution Data
    out.cumulativeCrankRevs = dv.getUint16(o, true);
    o += 2;
    out.lastCrankEventTime = dv.getUint16(o, true);
    o += 2;
  }
  return out;
}

/** Heart Rate Measurement (0x2A37). */
export function parseHeartRateMeasurement(dv: DataView): { heartRateBpm: number } {
  const flags = dv.getUint8(0);
  const is16 = (flags & 0x01) !== 0;
  const heartRateBpm = is16 ? dv.getUint16(1, true) : dv.getUint8(1);
  return { heartRateBpm };
}

export interface CscMeasurement {
  cumulativeWheelRevs?: number;
  lastWheelEventTime?: number; // 1/1024 s
  cumulativeCrankRevs?: number;
  lastCrankEventTime?: number; // 1/1024 s
}

/** CSC Measurement (0x2A5B). */
export function parseCscMeasurement(dv: DataView): CscMeasurement {
  const flags = dv.getUint8(0);
  let o = 1;
  const out: CscMeasurement = {};
  if (flags & 0x01) {
    out.cumulativeWheelRevs = dv.getUint32(o, true);
    o += 4;
    out.lastWheelEventTime = dv.getUint16(o, true);
    o += 2;
  }
  if (flags & 0x02) {
    out.cumulativeCrankRevs = dv.getUint16(o, true);
    o += 2;
    out.lastCrankEventTime = dv.getUint16(o, true);
    o += 2;
  }
  return out;
}

const U16 = 0x10000;

/**
 * Cadence (rpm) from successive cumulative crank revolutions + event times.
 * Event time is in 1/`timeUnit` s (1024 for CSC/CPS crank data). Handles the
 * 16-bit wrap of both counters. Returns null until two samples are seen or when
 * the wheel/crank hasn't moved.
 */
export class RevolutionCadence {
  private lastRevs: number | null = null;
  private lastTime: number | null = null;

  constructor(private readonly timeUnit = 1024) {}

  update(cumulativeRevs: number, lastEventTime: number): number | null {
    if (this.lastRevs === null || this.lastTime === null) {
      this.lastRevs = cumulativeRevs;
      this.lastTime = lastEventTime;
      return null;
    }
    let dRevs = cumulativeRevs - this.lastRevs;
    let dTime = lastEventTime - this.lastTime;
    if (dRevs < 0) dRevs += U16; // revs wrap
    if (dTime < 0) dTime += U16; // time wrap

    this.lastRevs = cumulativeRevs;
    this.lastTime = lastEventTime;

    if (dTime === 0) return null; // no new event → keep previous reading upstream
    const seconds = dTime / this.timeUnit;
    return (dRevs / seconds) * 60;
  }

  reset(): void {
    this.lastRevs = null;
    this.lastTime = null;
  }
}

/**
 * Speed (m/s) from successive cumulative wheel revolutions given a wheel
 * circumference in metres (default 2.105 m ≈ 700x25c).
 */
export class RevolutionSpeed {
  private lastRevs: number | null = null;
  private lastTime: number | null = null;

  constructor(
    private readonly wheelCircumferenceM = 2.105,
    private readonly timeUnit = 1024,
  ) {}

  update(cumulativeRevs: number, lastEventTime: number): number | null {
    if (this.lastRevs === null || this.lastTime === null) {
      this.lastRevs = cumulativeRevs;
      this.lastTime = lastEventTime;
      return null;
    }
    let dRevs = cumulativeRevs - this.lastRevs;
    let dTime = lastEventTime - this.lastTime;
    if (dRevs < 0) dRevs += 0x100000000; // wheel revs are uint32
    if (dTime < 0) dTime += U16;

    this.lastRevs = cumulativeRevs;
    this.lastTime = lastEventTime;

    if (dTime === 0) return null;
    const seconds = dTime / this.timeUnit;
    return (dRevs * this.wheelCircumferenceM) / seconds;
  }

  reset(): void {
    this.lastRevs = null;
    this.lastTime = null;
  }
}
