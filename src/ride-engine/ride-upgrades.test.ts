/**
 * Tests for the deep-dive engine upgrades: dt clamping, auto-pause + moving
 * time, running average power, altitude-adjusted air density, and drafting.
 */
import { describe, it, expect } from 'vitest';
import { RideEngineImpl, MAX_TICK_DT_MS, AUTO_PAUSE_AFTER_MS } from './ride-engine';
import { PolylineRoute } from './route';
import { ManualPowerSource, PriorityPowerArbiter } from './power-arbiter';
import type { RouteVertex } from './types';
import { airDensityAt, RHO, integrateMotion } from '@/physics/physics';
import { DEFAULT_RIDER, totalRideDistance } from './types';
import { draftFactor, DRAFT_FULL_FACTOR, MIN_FACTOR } from '@/multiplayer/drafting';
import type { PeerState } from '@/multiplayer/types';

function route(lengthM = 100_000, elevation: (d: number) => number = () => 0): PolylineRoute {
  const verts: RouteVertex[] = [];
  for (let d = 0; d <= lengthM; d += 10) {
    verts.push({ lat: 0, lon: d / 111320, distanceM: d, elevationM: elevation(d) });
  }
  return new PolylineRoute(verts);
}

/** Engine + arbiter + a manual power source, with a controllable clock. */
function rig(opts: { autoPause?: boolean; elevation?: (d: number) => number } = {}) {
  let clock = 1_000_000;
  const engine = new RideEngineImpl({ now: () => clock, autoPause: opts.autoPause ?? true });
  const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1 }); // ~instant EMA
  const src = new ManualPowerSource('pm');
  arbiter.register(src);
  engine.attachPowerArbiter(arbiter);
  engine.loadRoute(route(100_000, opts.elevation));
  engine.start();
  return {
    engine,
    setPower: (w: number) => src.push(w, clock),
    step(dtMs: number, n = 1) {
      for (let i = 0; i < n; i++) {
        clock += dtMs;
        src.push(src.latest()?.watts ?? 0, clock); // keep the sample fresh
        engine.tick(dtMs);
      }
    },
  };
}

describe('dt clamping', () => {
  it('caps a stalled-timer step at MAX_TICK_DT_MS', () => {
    const r = rig({ autoPause: false });
    r.setPower(200);
    r.step(100, 50); // spin up to speed
    const before = r.engine.getState();
    r.step(60_000); // simulated system sleep: one giant tick
    const after = r.engine.getState();
    // Time and distance advance by at most the clamped step, not a minute.
    expect(after.elapsedMs - before.elapsedMs).toBeLessThanOrEqual(MAX_TICK_DT_MS);
    expect(after.distanceM - before.distanceM).toBeLessThan(20); // ≤ ~0.5 s of travel
  });
});

describe('continuity across ride boundaries', () => {
  it('records the fractional last tick and refuses to restart a completed ride', () => {
    const r = rig();
    r.engine.loadRoute(route(10));
    r.engine.start();
    r.setPower(230);
    r.step(100, 25);
    const before = r.engine.getState();
    r.step(100, 30);
    const end = r.engine.getState();
    expect(before.status).toBe('riding');
    expect(end.status).toBe('finished');
    expect(end.distanceM).toBe(10);
    expect(end.elapsedMs % 100).toBeGreaterThan(0);
    expect(end.movingTimeMs).toBeLessThanOrEqual(end.elapsedMs);
    expect(end.position.lon).toBeCloseTo(10 / 111320, 8);
    r.engine.start();
    expect(r.engine.getState().status).toBe('finished');
  });

  it('rejects invalid deltas and does not inherit the previous grade or watts', () => {
    const r = rig({ elevation: d => d * 0.1 });
    r.setPower(270);
    r.step(100, 10);
    const before = r.engine.getState();
    for (const dt of [-1, 0, NaN, Infinity]) expect(r.engine.tick(dt)).toBe(before);
    r.engine.loadRoute(route(100));
    expect(r.engine.getState().powerW).toBe(0);
    r.engine.start();
    r.step(100);
    expect(r.engine.getState().gradePercent).toBe(0);
    expect(totalRideDistance({ laps: 3, distanceM: 1.5 }, 100)).toBe(301.5);
  });

  it('launches consistently with a delayed timer', () => {
    const a = rig();
    const b = rig();
    a.setPower(1100);
    b.setPower(1100);
    a.step(500);
    b.step(100, 5);
    expect(a.engine.getState().distanceM).toBeCloseTo(b.engine.getState().distanceM, 8);
    expect(a.engine.getState().speedKmh).toBeLessThan(9);
  });
});

describe('auto-pause + moving time', () => {
  it('freezes the clock at standstill and resumes with power', () => {
    const r = rig();
    // Never pedaled: standstill from the start → auto-pause after the delay.
    r.setPower(0);
    r.step(100, Math.ceil(AUTO_PAUSE_AFTER_MS / 100) + 5);
    const paused = r.engine.getState();
    expect(paused.autoPaused).toBe(true);

    const frozenElapsed = paused.elapsedMs;
    r.step(100, 50); // 5 more seconds at standstill
    expect(r.engine.getState().elapsedMs).toBe(frozenElapsed); // clock frozen

    r.setPower(150); // pedal again
    r.step(100, 30);
    const resumed = r.engine.getState();
    expect(resumed.autoPaused).toBe(false);
    expect(resumed.elapsedMs).toBeGreaterThan(frozenElapsed);
    expect(resumed.movingTimeMs).toBeGreaterThan(0);
  });

  it('movingTime excludes the coast-down and the standstill', () => {
    const r = rig();
    r.setPower(200);
    r.step(100, 100); // ride 10 s
    r.setPower(0);
    r.step(100, 6000); // coast for up to 10 min of sim time → full stop
    const s = r.engine.getState();
    expect(s.autoPaused).toBe(true); // reached standstill and auto-paused
    expect(s.movingTimeMs).toBeLessThan(s.elapsedMs); // sub-threshold tail excluded
  });

  it('can be disabled', () => {
    const r = rig({ autoPause: false });
    r.setPower(0);
    r.step(100, 100);
    const s = r.engine.getState();
    expect(s.autoPaused).toBe(false);
    expect(s.elapsedMs).toBe(100 * 100);
  });
});

describe('running average power', () => {
  it('tracks the time-weighted average over moving time', () => {
    const r = rig();
    r.setPower(200);
    r.step(100, 300); // long enough that the EMA settles at 200 W
    const s = r.engine.getState();
    expect(s.avgPowerW).toBeGreaterThan(150);
    expect(s.avgPowerW).toBeLessThanOrEqual(205);
  });
});

describe('altitude-adjusted air density', () => {
  it('airDensityAt matches the exponential model', () => {
    expect(airDensityAt(0)).toBeCloseTo(RHO, 5);
    expect(airDensityAt(2700)).toBeCloseTo(RHO * Math.exp(-2700 / 8500), 5);
    expect(airDensityAt(2700)).toBeLessThan(RHO * 0.75); // >25% thinner
  });

  it('same power yields more speed in thinner air', () => {
    let low = { v: 10, distanceM: 0 };
    let high = { v: 10, distanceM: 0 };
    for (let i = 0; i < 600; i++) {
      low = integrateMotion(low, { powerW: 250, gradePercent: 0, rho: airDensityAt(0) }, DEFAULT_RIDER, 0.1);
      high = integrateMotion(high, { powerW: 250, gradePercent: 0, rho: airDensityAt(2700) }, DEFAULT_RIDER, 0.1);
    }
    expect(high.v).toBeGreaterThan(low.v * 1.05);
  });
});

describe('drafting', () => {
  const peer = (distanceM: number, extra: Partial<PeerState> = {}): PeerState => ({
    id: `p${distanceM}`,
    name: 'Peer',
    distanceM,
    speedKmh: 35,
    powerW: 250,
    finished: false,
    ...extra,
  });

  it('no peers → no draft', () => {
    expect(draftFactor(1000, [])).toBe(1);
  });

  it('full draft close behind a wheel, fading with the gap', () => {
    expect(draftFactor(1000, [peer(1002)])).toBeCloseTo(DRAFT_FULL_FACTOR, 5);
    const mid = draftFactor(1000, [peer(1007)]);
    expect(mid).toBeGreaterThan(DRAFT_FULL_FACTOR);
    expect(mid).toBeLessThan(1);
    expect(draftFactor(1000, [peer(1013)])).toBe(1); // out of range
  });

  it('ignores riders behind and finished riders', () => {
    expect(draftFactor(1000, [peer(995)])).toBe(1);
    expect(draftFactor(1000, [peer(1002, { finished: true })])).toBe(1);
  });

  it('paceline deepens the draft but respects the floor', () => {
    const solo = draftFactor(1000, [peer(1002)]);
    const paceline = draftFactor(1000, [peer(1002), peer(1005), peer(1008), peer(1011)]);
    expect(paceline).toBeLessThan(solo);
    expect(paceline).toBeGreaterThanOrEqual(MIN_FACTOR);
  });

  it('deeper draft → faster at the same power', () => {
    let solo = { v: 10, distanceM: 0 };
    let drafting = { v: 10, distanceM: 0 };
    for (let i = 0; i < 600; i++) {
      solo = integrateMotion(solo, { powerW: 250, gradePercent: 0 }, DEFAULT_RIDER, 0.1);
      drafting = integrateMotion(drafting, { powerW: 250, gradePercent: 0, cdAFactor: 0.7 }, DEFAULT_RIDER, 0.1);
    }
    expect(drafting.v).toBeGreaterThan(solo.v * 1.08);
  });
});
