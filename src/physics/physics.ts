/**
 * Cycling physics — power to speed (ride-engine-spec.md §3).
 *
 * We integrate Newton's equation of motion with semi-implicit Euler rather than
 * solving the steady state each tick. This handles descents, inertia,
 * acceleration and coasting correctly — essential for a "Zwift-like" feel.
 */

import type { RiderProfile } from '@/ride-engine/types';

export const G = 9.8067; // gravity (m/s²)
export const RHO = 1.225; // air density at sea level, 15 °C (kg/m³)
export const V_EPS = 0.5; // anti-singularity floor for F = P/v (m/s)
/** Scale height of the exponential atmosphere model (m). */
export const RHO_SCALE_HEIGHT_M = 8500;

/**
 * Air density at altitude (exponential atmosphere): riding the Stelvio at
 * 2,700 m gives ~27% thinner air than sea level — same power, more speed.
 */
export function airDensityAt(elevationM: number): number {
  return RHO * Math.exp(-Math.max(0, elevationM) / RHO_SCALE_HEIGHT_M);
}

export interface MotionState {
  /** Speed (m/s). */
  v: number;
  /** Curvilinear distance travelled (m). */
  distanceM: number;
}

export interface MotionInputs {
  powerW: number;
  gradePercent: number;
  windSpeedMps?: number;
  rho?: number;
  /**
   * Multiplier on the rider's CdA (1 = no effect). Drafting behind another
   * rider reduces effective drag: e.g. 0.7 when sitting in the draft.
   */
  cdAFactor?: number;
}

/**
 * Advance the motion state by `dtSec` seconds.
 * Returns a new MotionState (does not mutate the input).
 */
export function integrateMotion(
  state: MotionState,
  inputs: MotionInputs,
  rider: RiderProfile,
  dtSec: number,
): MotionState {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return { ...state };
  const m = rider.riderWeightKg + rider.bikeWeightKg;
  if (!Number.isFinite(m) || m <= 0) return { ...state };
  const rho = inputs.rho ?? RHO;
  const wind = inputs.windSpeedMps ?? 0;
  const theta = Math.atan(inputs.gradePercent / 100);
  const pWheel = Number.isFinite(inputs.powerW) ? Math.max(0, inputs.powerW) * rider.drivetrainEff : 0;
  const cdA = rider.cdA * Math.max(0.5, Math.min(1, inputs.cdAFactor ?? 1));
  const roadForce = m * G * (Math.sin(theta) + rider.crr * Math.cos(theta));
  const tractionLimit = m * G * 0.45;
  // Short substeps keep a delayed 500 ms tick consistent with five normal ticks.
  // Limit wheel force at launch, then integrate distance at the mean velocity.
  const steps = Math.min(1000, Math.ceil(dtSec / 0.025));
  const dt = dtSec / steps;
  let { v, distanceM } = state;
  for (let i = 0; i < steps; i++) {
    const prop = Math.min(tractionLimit, pWheel / Math.max(v, V_EPS));
    const relative = v + wind;
    const aero = 0.5 * rho * cdA * relative * Math.abs(relative);
    const next = Math.max(0, v + ((prop - roadForce - aero) / m) * dt);
    distanceM += (v + next) * 0.5 * dt;
    v = next;
  }
  return { v, distanceM };
}

/**
 * Analytic steady-state speed on flat ground for a given power — used by tests
 * to verify the integrator converges. Solves 0 = P/v - crr*m*g - 0.5*rho*cdA*v²
 * via bisection.
 */
export function steadyStateSpeed(
  powerW: number,
  rider: RiderProfile,
  gradePercent = 0,
  rho = RHO,
): number {
  const m = rider.riderWeightKg + rider.bikeWeightKg;
  const theta = Math.atan(gradePercent / 100);
  const pWheel = powerW * rider.drivetrainEff;

  const netForce = (v: number): number => {
    const fProp = v > V_EPS ? pWheel / v : pWheel / V_EPS;
    const fGrav = m * G * Math.sin(theta);
    const fRoll = rider.crr * m * G * Math.cos(theta);
    const fAero = 0.5 * rho * rider.cdA * v * v;
    return fProp - fGrav - fRoll - fAero;
  };

  let lo = 0;
  let hi = 30; // 108 km/h upper bound
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (netForce(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
