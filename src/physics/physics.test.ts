import { describe, it, expect } from 'vitest';
import { integrateMotion, steadyStateSpeed, type MotionState } from './physics';
import { DEFAULT_RIDER, type RiderProfile } from '@/ride-engine/types';

const rider: RiderProfile = { ...DEFAULT_RIDER };

/** Run the integrator to convergence at fixed power/grade. */
function converge(
  powerW: number,
  gradePercent: number,
  seconds = 1200,
  dt = 0.1,
): MotionState {
  let s: MotionState = { v: 0, distanceM: 0 };
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    s = integrateMotion(s, { powerW, gradePercent }, rider, dt);
  }
  return s;
}

describe('integrateMotion — flat', () => {
  it('converges to the analytic steady-state speed on flat ground', () => {
    const analytic = steadyStateSpeed(250, rider, 0); // m/s
    const s = converge(250, 0);
    expect(s.v).toBeCloseTo(analytic, 1);
    // Sanity: 250 W on the flat is roughly 30-40 km/h for this rider/aero.
    expect(s.v * 3.6).toBeGreaterThan(30);
    expect(s.v * 3.6).toBeLessThan(42);
  });

  it('higher power => higher steady speed', () => {
    expect(converge(300, 0).v).toBeGreaterThan(converge(150, 0).v);
  });
});

describe('integrateMotion — climb', () => {
  it('reaches a much lower speed on an 8% climb than on the flat', () => {
    const flat = converge(250, 0).v;
    const climb = converge(250, 8).v;
    expect(climb).toBeLessThan(flat);
    // ~250 W up 8% for an 83 kg system is roughly 10-16 km/h
    expect(climb * 3.6).toBeGreaterThan(6);
    expect(climb * 3.6).toBeLessThan(20);
  });

  it('matches analytic steady state on the climb', () => {
    const analytic = steadyStateSpeed(250, rider, 8);
    expect(converge(250, 8).v).toBeCloseTo(analytic, 1);
  });
});

describe('integrateMotion — descent at zero power', () => {
  it('accelerates from rest on a -6% descent with no power (gravity assist)', () => {
    let s: MotionState = { v: 0, distanceM: 0 };
    for (let i = 0; i < 50; i++) {
      s = integrateMotion(s, { powerW: 0, gradePercent: -6 }, rider, 0.1);
    }
    expect(s.v).toBeGreaterThan(1); // clearly moving
  });

  it('converges toward the aero-limited terminal speed on a descent', () => {
    const analytic = steadyStateSpeed(0, rider, -6);
    const s = converge(0, -6);
    expect(s.v).toBeCloseTo(analytic, 1);
    expect(s.v).toBeGreaterThan(5);
  });
});

describe('integrateMotion — freewheel / coasting', () => {
  it('decelerates on the flat when power drops to zero', () => {
    // spin up first
    let s = converge(250, 0);
    const vStart = s.v;
    for (let i = 0; i < 100; i++) {
      s = integrateMotion(s, { powerW: 0, gradePercent: 0 }, rider, 0.1);
    }
    expect(s.v).toBeLessThan(vStart);
  });

  it('never goes negative (no reverse)', () => {
    let s: MotionState = { v: 0.2, distanceM: 0 };
    for (let i = 0; i < 100; i++) {
      s = integrateMotion(s, { powerW: 0, gradePercent: 5 }, rider, 0.1);
    }
    expect(s.v).toBeGreaterThanOrEqual(0);
  });
});
