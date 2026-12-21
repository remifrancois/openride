/**
 * FIT activity export — a minimal, spec-correct binary encoder.
 *
 * Writes file_id, record (per sample), session and activity messages with a
 * 14-byte header and the FIT CRC-16 trailer. This subset is accepted by
 * Strava, Garmin Connect, intervals.icu and GoldenCheetah.
 *
 * Encoding facts used here:
 * - FIT epoch = 1989-12-31T00:00:00Z (offset 631065600 s from Unix).
 * - Coordinates are "semicircles": degrees × 2³¹ / 180.
 * - altitude u16 = (m + 500) × 5 ; distance u32 = m × 100 ;
 *   speed u16 = m/s × 1000 ; power u16 = W.
 */

import type { Activity } from '@/models/types';

export const FIT_EPOCH_OFFSET_S = 631_065_600;

// ---- CRC-16 (FIT variant) ---------------------------------------------------

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
];

export function fitCrc(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    const byte = bytes[i];
    let tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[byte & 0xf];
    tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(byte >> 4) & 0xf];
  }
  return crc & 0xffff;
}

// ---- Byte writer -------------------------------------------------------------

class ByteWriter {
  private chunks: number[] = [];

  u8(v: number): void {
    this.chunks.push(v & 0xff);
  }
  u16(v: number): void {
    this.u8(v);
    this.u8(v >> 8);
  }
  u32(v: number): void {
    this.u16(v);
    this.u16(Math.floor(v / 0x10000));
  }
  s32(v: number): void {
    this.u32(v < 0 ? v + 0x100000000 : v);
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.chunks);
  }
}

// ---- Message definitions ------------------------------------------------------

interface FieldDef {
  num: number;
  size: number;
  baseType: number; // 0x84=u16, 0x86=u32, 0x85=s32, 0x02=u8, 0x00=enum, 0x8c=u32z
}

function writeDefinition(w: ByteWriter, localType: number, globalNum: number, fields: FieldDef[]): void {
  w.u8(0x40 | localType); // definition record header
  w.u8(0); // reserved
  w.u8(0); // little-endian
  w.u16(globalNum);
  w.u8(fields.length);
  for (const f of fields) {
    w.u8(f.num);
    w.u8(f.size);
    w.u8(f.baseType);
  }
}

function toFitTime(unixMs: number): number {
  return Math.max(0, Math.round(unixMs / 1000) - FIT_EPOCH_OFFSET_S);
}

export function toSemicircles(degrees: number): number {
  return Math.round((degrees * 2 ** 31) / 180);
}

// ---- Encoder -----------------------------------------------------------------

/** Encode an OpenRide activity as a FIT file (Uint8Array ready for download). */
export function activityToFit(activity: Activity): Uint8Array {
  const w = new ByteWriter();
  const startMs = new Date(activity.startedAt).getTime();
  const sum = activity.summary;

  // file_id (global 0, local 0): type, manufacturer, product, time_created
  writeDefinition(w, 0, 0, [
    { num: 0, size: 1, baseType: 0x00 }, // type
    { num: 1, size: 2, baseType: 0x84 }, // manufacturer
    { num: 2, size: 2, baseType: 0x84 }, // product
    { num: 4, size: 4, baseType: 0x86 }, // time_created
  ]);
  w.u8(0x00); // data, local 0
  w.u8(4); // type = activity
  w.u16(0xff); // manufacturer = development
  w.u16(0);
  w.u32(toFitTime(startMs));

  // record (global 20, local 1)
  writeDefinition(w, 1, 20, [
    { num: 253, size: 4, baseType: 0x86 }, // timestamp
    { num: 0, size: 4, baseType: 0x85 }, // position_lat
    { num: 1, size: 4, baseType: 0x85 }, // position_long
    { num: 2, size: 2, baseType: 0x84 }, // altitude
    { num: 5, size: 4, baseType: 0x86 }, // distance
    { num: 6, size: 2, baseType: 0x84 }, // speed
    { num: 7, size: 2, baseType: 0x84 }, // power
    { num: 3, size: 1, baseType: 0x02 }, // heart_rate
    { num: 4, size: 1, baseType: 0x02 }, // cadence
  ]);
  for (const s of activity.samples) {
    w.u8(0x01); // data, local 1
    w.u32(toFitTime(startMs + s.t));
    w.s32(toSemicircles(s.position.lat));
    w.s32(toSemicircles(s.position.lon));
    w.u16(Math.round((s.elevationM + 500) * 5));
    w.u32(Math.round(s.km * 1000 * 100));
    w.u16(Math.round((s.velocityMps ?? 0) * 1000));
    w.u16(Math.max(0, Math.round(s.watts)));
    w.u8(s.heartRateBpm !== undefined ? Math.round(s.heartRateBpm) : 0xff);
    w.u8(s.cadenceRpm !== undefined ? Math.round(s.cadenceRpm) : 0xff);
  }

  // session (global 18, local 2)
  const endFit = toFitTime(startMs + sum.durationMs);
  writeDefinition(w, 2, 18, [
    { num: 253, size: 4, baseType: 0x86 }, // timestamp (end)
    { num: 2, size: 4, baseType: 0x86 }, // start_time
    { num: 7, size: 4, baseType: 0x86 }, // total_elapsed_time (s × 1000)
    { num: 8, size: 4, baseType: 0x86 }, // total_timer_time (s × 1000)
    { num: 9, size: 4, baseType: 0x86 }, // total_distance (m × 100)
    { num: 5, size: 1, baseType: 0x00 }, // sport
    { num: 20, size: 2, baseType: 0x84 }, // avg_power
    { num: 21, size: 2, baseType: 0x84 }, // max_power
  ]);
  w.u8(0x02);
  w.u32(endFit);
  w.u32(toFitTime(startMs));
  w.u32(Math.round(sum.durationMs));
  w.u32(Math.round(sum.movingTimeMs));
  w.u32(Math.round(sum.distanceKm * 1000 * 100));
  w.u8(2); // sport = cycling
  w.u16(Math.round(sum.avgPowerW));
  w.u16(Math.round(sum.maxPowerW));

  // activity (global 34, local 3)
  writeDefinition(w, 3, 34, [
    { num: 253, size: 4, baseType: 0x86 }, // timestamp
    { num: 0, size: 4, baseType: 0x86 }, // total_timer_time
    { num: 1, size: 2, baseType: 0x84 }, // num_sessions
    { num: 2, size: 1, baseType: 0x00 }, // type = manual
  ]);
  w.u8(0x03);
  w.u32(endFit);
  w.u32(Math.round(sum.durationMs));
  w.u16(1);
  w.u8(0);

  const data = w.bytes();

  // 14-byte header + data + CRC trailer.
  const header = new Uint8Array(14);
  const dv = new DataView(header.buffer);
  header[0] = 14; // header size
  header[1] = 0x20; // protocol version 2.0
  dv.setUint16(2, 2194, true); // profile version
  dv.setUint32(4, data.length, true);
  header[8] = 0x2e; // '.'
  header[9] = 0x46; // 'F'
  header[10] = 0x49; // 'I'
  header[11] = 0x54; // 'T'
  dv.setUint16(12, fitCrc(header, 0, 12), true); // header CRC

  const out = new Uint8Array(header.length + data.length + 2);
  out.set(header, 0);
  out.set(data, header.length);
  const fileCrc = fitCrc(out, 0, header.length + data.length);
  out[out.length - 2] = fileCrc & 0xff;
  out[out.length - 1] = (fileCrc >> 8) & 0xff;
  return out;
}
