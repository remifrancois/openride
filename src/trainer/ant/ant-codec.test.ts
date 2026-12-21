import { describe, it, expect } from 'vitest';
import {
  SYNC,
  MSG,
  checksum,
  buildMessage,
  AntFrameParser,
  buildSetNetworkKey,
  buildSetChannelId,
  buildFecTargetPower,
  buildFecTrackResistance,
  buildFecBasicResistance,
  parseFecBroadcast,
  ANT_PLUS_NETWORK_KEY,
} from './ant-codec';

describe('ANT framing', () => {
  it('builds a framed message with XOR checksum', () => {
    const msg = buildMessage(MSG.OPEN_CHANNEL, [0]);
    expect(msg[0]).toBe(SYNC);
    expect(msg[1]).toBe(1); // payload length
    expect(msg[2]).toBe(MSG.OPEN_CHANNEL);
    expect(msg[3]).toBe(0);
    expect(msg[4]).toBe(checksum(msg.subarray(0, 4)));
  });

  it('network key message carries the 8-byte ANT+ key', () => {
    const msg = buildSetNetworkKey(0);
    expect(msg[1]).toBe(9); // network + 8 key bytes
    expect(Array.from(msg.subarray(4, 12))).toEqual(Array.from(ANT_PLUS_NETWORK_KEY));
  });

  it('channel id uses wildcard pairing for FE-C (device type 17)', () => {
    const msg = buildSetChannelId(0);
    expect(msg[2]).toBe(MSG.SET_CHANNEL_ID);
    expect(msg[6]).toBe(17); // FE-C device type
  });
});

describe('AntFrameParser', () => {
  it('parses a whole frame', () => {
    const parser = new AntFrameParser();
    const msgs = parser.push(buildMessage(MSG.STARTUP, [0x20]));
    expect(msgs).toHaveLength(1);
    expect(msgs[0].msgId).toBe(MSG.STARTUP);
    expect(Array.from(msgs[0].payload)).toEqual([0x20]);
  });

  it('reassembles frames split across chunks', () => {
    const parser = new AntFrameParser();
    const frame = buildMessage(MSG.BROADCAST_DATA, [0, 16, 25, 4, 100, 0x10, 0x27, 0, 0x20]);
    expect(parser.push(frame.subarray(0, 3))).toHaveLength(0);
    const msgs = parser.push(frame.subarray(3));
    expect(msgs).toHaveLength(1);
    expect(msgs[0].msgId).toBe(MSG.BROADCAST_DATA);
  });

  it('parses multiple frames from one chunk', () => {
    const parser = new AntFrameParser();
    const a = buildMessage(MSG.STARTUP, [0x20]);
    const b = buildMessage(MSG.CHANNEL_RESPONSE, [0, 0x4b, 0]);
    const joined = new Uint8Array([...a, ...b]);
    const msgs = parser.push(joined);
    expect(msgs.map((m) => m.msgId)).toEqual([MSG.STARTUP, MSG.CHANNEL_RESPONSE]);
  });

  it('resyncs after garbage and drops corrupt frames', () => {
    const parser = new AntFrameParser();
    const good = buildMessage(MSG.STARTUP, [0x20]);
    const corrupt = buildMessage(MSG.STARTUP, [0x20]);
    corrupt[corrupt.length - 1] ^= 0xff; // break checksum
    const stream = new Uint8Array([0x00, 0x13, ...corrupt, ...good]);
    const msgs = parser.push(stream);
    expect(msgs).toHaveLength(1); // corrupt dropped, good parsed
  });
});

describe('FE-C control pages', () => {
  it('encodes target power in 0.25 W units (page 49)', () => {
    const msg = buildFecTargetPower(0, 250);
    // payload: [channel, 0x31, ...5 reserved, powerLSB, powerMSB]
    expect(msg[4]).toBe(0x31);
    const raw = msg[10] | (msg[11] << 8);
    expect(raw).toBe(1000); // 250 W × 4
  });

  it('encodes track resistance grade with the −200% offset (page 51)', () => {
    const flat = buildFecTrackResistance(0, 0);
    const rawFlat = flat[9] | (flat[10] << 8);
    expect(rawFlat).toBe(20000); // (0+200)/0.01

    const climb = buildFecTrackResistance(0, 6.5);
    const rawClimb = climb[9] | (climb[10] << 8);
    expect(rawClimb).toBe(20650);
  });

  it('encodes basic resistance in 0.5% units (page 48)', () => {
    const msg = buildFecBasicResistance(0, 50);
    expect(msg[4]).toBe(0x30);
    expect(msg[11]).toBe(100); // 50% × 2
  });
});

describe('FE-C telemetry pages', () => {
  it('decodes page 16 (general FE): speed + distance', () => {
    // payload: [channel, page16, equipType, elapsed(0.25s), dist(m), speedLSB, speedMSB, hr, caps]
    const payload = Uint8Array.of(0, 16, 25, 8, 120, 0x10, 0x27, 0xff, 0x20);
    const d = parseFecBroadcast(payload);
    expect(d).not.toBeNull();
    if (d?.page === 16) {
      expect(d.elapsedSec).toBe(2); // 8 × 0.25
      expect(d.distanceM).toBe(120);
      expect(d.speedMps).toBeCloseTo(10, 3); // 0x2710 = 10000 × 0.001
    }
  });

  it('decodes page 25 (trainer): power + cadence, honoring invalid markers', () => {
    // payload: [channel, page25, evt, cadence, accPowLSB, accPowMSB, powLSB, powMSB(4bit)|flags, status]
    const payload = Uint8Array.of(0, 25, 1, 90, 0, 0, 0xfa, 0x00, 0);
    const d = parseFecBroadcast(payload);
    if (d?.page === 25) {
      expect(d.cadenceRpm).toBe(90);
      expect(d.powerW).toBe(250);
    }
    const invalid = Uint8Array.of(0, 25, 1, 0xff, 0, 0, 0xff, 0x0f, 0);
    const di = parseFecBroadcast(invalid);
    if (di?.page === 25) {
      expect(di.cadenceRpm).toBeUndefined();
      expect(di.powerW).toBeUndefined();
    }
  });

  it('returns null for unknown pages and short payloads', () => {
    expect(parseFecBroadcast(Uint8Array.of(0, 99, 0, 0, 0, 0, 0, 0, 0))).toBeNull();
    expect(parseFecBroadcast(Uint8Array.of(0, 16))).toBeNull();
  });
});
