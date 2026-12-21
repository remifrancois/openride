import { describe, it, expect, beforeEach } from 'vitest';
import { RideEngineImpl } from './ride-engine';
import { PolylineRoute } from './route';
import { PriorityPowerArbiter, TrainerPowerSource } from './power-arbiter';
import type { RouteVertex } from './types';
import type { SimulationParams } from '@/trainer/types';
import { MockTrainerDevice } from '@/trainer/mock-device';

/** Flat route of `lengthM` metres (elevation 0 everywhere). */
function flatRoute(lengthM = 300, loop = false): PolylineRoute {
  const verts: RouteVertex[] = [];
  for (let d = 0; d <= lengthM; d += 10) {
    verts.push({ lat: 0, lon: d / 111320, distanceM: d, elevationM: 0 });
  }
  return new PolylineRoute(verts, { loop });
}

describe('RideEngine — state machine', () => {
  let clock: number;
  let engine: RideEngineImpl;

  beforeEach(() => {
    clock = 0;
    engine = new RideEngineImpl({ now: () => clock });
    engine.loadRoute(flatRoute());
  });

  it('starts idle after loading a route', () => {
    expect(engine.getState().status).toBe('idle');
    expect(engine.getState().distanceM).toBe(0);
  });

  it('does not advance while idle', () => {
    clock += 100;
    const s = engine.tick(100);
    expect(s.status).toBe('idle');
    expect(s.distanceM).toBe(0);
  });

  it('transitions idle → riding → paused → riding', () => {
    engine.start();
    expect(engine.getState().status).toBe('riding');
    engine.pause();
    expect(engine.getState().status).toBe('paused');
    engine.resume();
    expect(engine.getState().status).toBe('riding');
  });

  it('reset returns to idle at distance 0', () => {
    engine.start();
    clock += 100;
    engine.tick(100);
    engine.reset();
    expect(engine.getState().status).toBe('idle');
    expect(engine.getState().distanceM).toBe(0);
  });

  it('pushes grade 0 to the trainer on pause', () => {
    const sims: SimulationParams[] = [];
    engine.onSimulation((p) => sims.push(p));
    engine.start();
    engine.pause();
    expect(sims.at(-1)?.gradePercent).toBe(0);
  });
});

describe('RideEngine — tick physics', () => {
  it('advances distance and reports positive speed under power', () => {
    let clock = 0;
    const engine = new RideEngineImpl({ now: () => clock });
    engine.loadRoute(flatRoute(1000));
    const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    const dev = new MockTrainerDevice();
    const src = new TrainerPowerSource(dev);
    arbiter.register(src);
    engine.attachPowerArbiter(arbiter);
    engine.start();

    for (let i = 0; i < 100; i++) {
      clock += 100;
      dev.pushTelemetry({ power: 200, timestamp: clock });
      engine.tick(100);
    }
    const s = engine.getState();
    expect(s.distanceM).toBeGreaterThan(0);
    expect(s.speedKmh).toBeGreaterThan(0);
    expect(s.powerW).toBeGreaterThan(0);
  });
});

describe('RideEngine — SIM throttling', () => {
  it('emits SIM roughly at ~1 Hz on stable flat grade, not every tick', () => {
    let clock = 0;
    const engine = new RideEngineImpl({ now: () => clock });
    engine.loadRoute(flatRoute(2000));
    const arbiter = new PriorityPowerArbiter();
    const dev = new MockTrainerDevice();
    arbiter.register(new TrainerPowerSource(dev));
    engine.attachPowerArbiter(arbiter);
    const sims: SimulationParams[] = [];
    engine.onSimulation((p) => sims.push(p));
    engine.start();

    // 10 s at 10 Hz = 100 ticks. Expect on the order of ~10 emits, far below 100.
    for (let i = 0; i < 100; i++) {
      clock += 100;
      dev.pushTelemetry({ power: 180, timestamp: clock });
      engine.tick(100);
    }
    expect(sims.length).toBeGreaterThan(0);
    expect(sims.length).toBeLessThan(30);
  });
});

describe('RideEngine — end-to-end (mock trainer, doc 2 §10)', () => {
  it('rides a real-length route to the finish with no hardware', () => {
    let clock = 0;
    const engine = new RideEngineImpl({ now: () => clock });
    const route = flatRoute(300); // ~300 m
    engine.loadRoute(route);

    const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    const dev = new MockTrainerDevice();
    arbiter.register(new TrainerPowerSource(dev));
    engine.attachPowerArbiter(arbiter);

    const sims: SimulationParams[] = [];
    engine.onSimulation((p) => {
      sims.push(p);
      void dev.setSimulation(p);
    });

    engine.start();
    let finished = false;
    for (let i = 0; i < 2000 && !finished; i++) {
      clock += 100;
      dev.pushTelemetry({ power: 200, timestamp: clock });
      const s = engine.tick(100);
      finished = s.status === 'finished';
    }

    const s = engine.getState();
    expect(finished).toBe(true);
    expect(s.status).toBe('finished');
    expect(s.distanceM).toBeCloseTo(route.totalDistanceM, 0);
    expect(sims.length).toBeGreaterThan(0);
    // On finish, the last SIM command must be neutral (grade 0).
    expect(dev.lastSimulation?.gradePercent).toBe(0);
  });

  it('never finishes a loop route and counts laps', () => {
    let clock = 0;
    const engine = new RideEngineImpl({ now: () => clock });
    const route = flatRoute(200, true);
    engine.loadRoute(route);
    const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    const dev = new MockTrainerDevice();
    arbiter.register(new TrainerPowerSource(dev));
    engine.attachPowerArbiter(arbiter);
    engine.start();

    for (let i = 0; i < 1000; i++) {
      clock += 100;
      dev.pushTelemetry({ power: 250, timestamp: clock });
      engine.tick(100);
    }
    const s = engine.getState();
    expect(s.status).toBe('riding');
    expect(s.laps).toBeGreaterThanOrEqual(1);
    expect(s.distanceM).toBeLessThanOrEqual(route.totalDistanceM);
  });
});


describe('RideEngine — trainer difficulty', () => {
  /** Constant-grade route: elevation rises `gradePct` per horizontal metre. */
  function climbRoute(lengthM: number, gradePct: number): PolylineRoute {
    const verts: RouteVertex[] = [];
    for (let d = 0; d <= lengthM; d += 10) {
      verts.push({ lat: 0, lon: d / 111320, distanceM: d, elevationM: (d * gradePct) / 100 });
    }
    return new PolylineRoute(verts, { loop: false });
  }

  function runWithDifficulty(difficulty: number): {
    simGrade: number;
    stateGrade: number;
    distanceM: number;
  } {
    let clock = 0;
    const engine = new RideEngineImpl({ now: () => clock });
    engine.loadRoute(climbRoute(5000, 6)); // steady 6% climb
    const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    const dev = new MockTrainerDevice();
    arbiter.register(new TrainerPowerSource(dev));
    engine.attachPowerArbiter(arbiter);
    engine.setRider({
      riderWeightKg: 75,
      bikeWeightKg: 8,
      crr: 0.004,
      cdA: 0.42,
      drivetrainEff: 0.976,
      trainerDifficultyPercent: difficulty,
    });
    const sims: SimulationParams[] = [];
    engine.onSimulation((p) => sims.push(p));
    engine.start();
    for (let i = 0; i < 300; i++) {
      clock += 100;
      dev.pushTelemetry({ power: 250, timestamp: clock });
      engine.tick(100);
    }
    const s = engine.getState();
    return { simGrade: sims.at(-1)!.gradePercent, stateGrade: s.gradePercent, distanceM: s.distanceM };
  }

  it('at 100% the trainer receives the full (smoothed) grade', () => {
    const r = runWithDifficulty(100);
    expect(r.simGrade).toBeCloseTo(r.stateGrade, 5);
    expect(r.stateGrade).toBeGreaterThan(4); // converging toward 6%
  });

  it('at 50% the felt grade is half, but avatar physics are unchanged', () => {
    const full = runWithDifficulty(100);
    const half = runWithDifficulty(50);
    expect(half.simGrade).toBeCloseTo(half.stateGrade * 0.5, 5);
    // Same power → same avatar progress regardless of difficulty.
    expect(half.distanceM).toBeCloseTo(full.distanceM, 6);
  });

  it('at 0% the trainer is told flat while the avatar still climbs', () => {
    const r = runWithDifficulty(0);
    expect(r.simGrade).toBe(0);
    expect(r.stateGrade).toBeGreaterThan(0);
  });
});
