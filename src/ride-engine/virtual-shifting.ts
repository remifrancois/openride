/**
 * Virtual shifting (Zwift Cog-style) over standard FTMS/FE-C.
 *
 * With a single-cog trainer (or any trainer), gears are emulated in software:
 * the app holds the trainer in ERG mode and computes the power a real drivetrain
 * would demand at the rider's current cadence in the selected gear on the
 * current grade. Shifting up makes the same cadence cost more watts — exactly
 * like dropping to a smaller sprocket.
 *
 *   wheel speed  v = cadence/60 × gearRatio × wheelCircumference
 *   target power P = steady-state power to hold v on the current grade
 *                    (gravity + rolling + aero, from the physics model)
 *
 * Pure functions — the ride store wires them to the trainer.
 */

import type { RiderProfile } from '@/ride-engine/types';
import { G, RHO, V_EPS } from '@/physics/physics';

/** 700x25c effective wheel circumference (m). */
export const WHEEL_CIRCUMFERENCE_M = 2.105;

/**
 * 24 virtual gears — chainring/cog ratios spanning a compact road setup
 * (34×34 ≈ 1.0 up to 50×11 ≈ 4.55), log-spaced like a real cassette.
 */
export const GEAR_RATIOS: number[] = Array.from({ length: 24 }, (_, i) => {
  const lo = Math.log(1.0);
  const hi = Math.log(4.55);
  return Math.exp(lo + ((hi - lo) * i) / 23);
});

export const DEFAULT_GEAR = 12; // 1-based "middle of the cassette"

export function clampGear(gear: number): number {
  return Math.max(1, Math.min(GEAR_RATIOS.length, Math.round(gear)));
}

/** Human label like "12/24 (2.05)". */
export function gearLabel(gear: number): string {
  const g = clampGear(gear);
  return `${g}/${GEAR_RATIOS.length} (${GEAR_RATIOS[g - 1].toFixed(2)})`;
}

/** Rear-wheel speed (m/s) for a cadence in a gear. */
export function wheelSpeedMps(cadenceRpm: number, gear: number, wheelCircumferenceM = WHEEL_CIRCUMFERENCE_M): number {
  const ratio = GEAR_RATIOS[clampGear(gear) - 1];
  return (Math.max(0, cadenceRpm) / 60) * ratio * wheelCircumferenceM;
}

/**
 * Steady-state power (W) needed to hold speed `v` on `gradePercent` — the ERG
 * target that emulates riding in that gear at that cadence.
 */
export function powerForSpeed(v: number, gradePercent: number, rider: RiderProfile, rho = RHO): number {
  if (v <= 0) return 0;
  const m = rider.riderWeightKg + rider.bikeWeightKg;
  const theta = Math.atan(gradePercent / 100);
  const fGrav = m * G * Math.sin(theta);
  const fRoll = rider.crr * m * G * Math.cos(theta);
  const fAero = 0.5 * rho * rider.cdA * v * v;
  const vEff = Math.max(v, V_EPS);
  const pWheel = (fGrav + fRoll + fAero) * vEff;
  return Math.max(0, pWheel / rider.drivetrainEff);
}

export interface VirtualShiftTarget {
  targetPowerW: number;
  wheelSpeedMps: number;
}

/** ERG target for the current cadence/gear/grade (clamped to sane trainer range). */
export function virtualShiftTarget(
  cadenceRpm: number | undefined,
  gear: number,
  gradePercent: number,
  rider: RiderProfile,
  maxPowerW = 1500,
): VirtualShiftTarget {
  // No cadence → freewheel: hold a minimal resistance instead of slamming to 0.
  const cad = cadenceRpm ?? 0;
  const v = wheelSpeedMps(cad, gear);
  const p = Math.min(maxPowerW, Math.round(powerForSpeed(v, gradePercent, rider)));
  return { targetPowerW: p, wheelSpeedMps: v };
}
