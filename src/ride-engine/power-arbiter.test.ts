import { describe, it, expect } from 'vitest';
import {
  PriorityPowerArbiter,
  ManualPowerSource,
  TrainerPowerSource,
  STALE_MS,
} from './power-arbiter';
import { MockTrainerDevice } from '@/trainer/mock-device';

describe('PriorityPowerArbiter', () => {
  it('returns 0 W with no sources', () => {
    const a = new PriorityPowerArbiter();
    expect(a.currentW(1000)).toBe(0);
    expect(a.activeSourceId(1000)).toBeNull();
  });

  it('prefers the power-meter over the trainer by default', () => {
    const a = new PriorityPowerArbiter({ smoothingTauMs: 0 }); // no smoothing for exact assert
    const pm = new ManualPowerSource('pm', 'power-meter');
    const tr = new ManualPowerSource('tr', 'trainer');
    a.register(pm);
    a.register(tr);
    pm.push(200, 1000);
    tr.push(180, 1000);
    expect(a.currentW(1000)).toBe(200);
    expect(a.activeSourceId(1000)).toBe('pm');
  });

  it('falls through to the trainer when the power-meter is stale', () => {
    const a = new PriorityPowerArbiter({ smoothingTauMs: 0 });
    const pm = new ManualPowerSource('pm', 'power-meter');
    const tr = new ManualPowerSource('tr', 'trainer');
    a.register(pm);
    a.register(tr);
    pm.push(200, 0);
    tr.push(180, 5000);
    const now = 5000; // pm sample is 5 s old > STALE_MS
    expect(now - 0).toBeGreaterThan(STALE_MS);
    expect(a.currentW(now)).toBe(180);
    expect(a.activeSourceId(now)).toBe('tr');
  });

  it('falls back to 0 W when all sources are stale (avatar coasts)', () => {
    const a = new PriorityPowerArbiter({ smoothingTauMs: 0 });
    const tr = new ManualPowerSource('tr', 'trainer');
    a.register(tr);
    tr.push(180, 0);
    expect(a.currentW(10_000)).toBe(0);
  });

  it('smooths with an EMA toward a constant source', () => {
    const a = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    const tr = new ManualPowerSource('tr', 'trainer');
    a.register(tr);
    let w = 0;
    for (let t = 0; t <= 8000; t += 100) {
      tr.push(200, t);
      w = a.currentW(t);
    }
    expect(w).toBeCloseTo(200, 0);
  });

  it('rejects invalid readings and stops applying stale power immediately', () => {
    const arbiter = new PriorityPowerArbiter();
    const pm = new ManualPowerSource('pm');
    arbiter.register(pm);
    pm.push(300, 0);
    expect(arbiter.currentW(0)).toBe(300);
    expect(arbiter.currentW(STALE_MS + 1)).toBe(0);
    for (const watts of [NaN, Infinity, -1, 65535]) {
      pm.push(watts, 5000);
      expect(arbiter.activeSourceId(5000)).toBeNull();
      expect(arbiter.currentW(5000)).toBe(0);
    }
    pm.push(250, 6000);
    expect(arbiter.currentW(5000)).toBe(0);
    expect(arbiter.currentW(6000)).toBe(250);
  });

  it('unregister removes a source', () => {
    const a = new PriorityPowerArbiter({ smoothingTauMs: 0 });
    const tr = new ManualPowerSource('tr', 'trainer');
    a.register(tr);
    tr.push(180, 1000);
    expect(a.currentW(1000)).toBe(180);
    a.unregister('tr');
    expect(a.currentW(1000)).toBe(0);
  });
});

describe('TrainerPowerSource', () => {
  it('captures the latest power/cadence from trainer telemetry', () => {
    const dev = new MockTrainerDevice({ id: 'mock' });
    const src = new TrainerPowerSource(dev);
    expect(src.latest()).toBeNull();
    dev.pushTelemetry({ power: 210, cadence: 90, timestamp: 1234 });
    expect(src.latest()).toEqual({ watts: 210, timestamp: 1234 });
    expect(src.cadenceRpm).toBe(90);
    expect(src.kind).toBe('trainer');
    src.dispose();
  });
});
