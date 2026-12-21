import { DEFAULT_RIDER, type RiderProfile } from '@/ride-engine/types';

export function bounded(value: number | undefined, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function riderSettings(p: Partial<RiderProfile>, base: RiderProfile = DEFAULT_RIDER): RiderProfile {
  return {
    riderWeightKg: bounded(p.riderWeightKg, 25, 250, base.riderWeightKg),
    bikeWeightKg: bounded(p.bikeWeightKg, 3, 50, base.bikeWeightKg),
    trainerDifficultyPercent: bounded(p.trainerDifficultyPercent, 0, 100, base.trainerDifficultyPercent),
    crr: bounded(p.crr, 0.001, 0.02, base.crr),
    cdA: bounded(p.cdA, 0.15, 1, base.cdA),
    drivetrainEff: bounded(p.drivetrainEff, 0.5, 1, base.drivetrainEff),
  };
}
