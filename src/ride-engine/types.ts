/**
 * Ride Engine domain contracts — normative types from ride-engine-spec.md §2.
 *
 * The Ride Engine turns measured power + an OSM route into a moving avatar on a
 * 2D map, and drives trainer resistance in SIM mode. It depends only on the
 * `TrainerDevice`/`SimulationParams` domain (doc 1) and `ElevationProvider`.
 */

import type { SimulationParams, Unsubscribe } from '@/trainer/types';

export type { Unsubscribe };

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface RouteVertex extends GeoPoint {
  /** Cumulative curvilinear distance from the start (m). */
  distanceM: number;
  /** Smoothed elevation (m) — see spec §5. */
  elevationM: number;
}

export interface Route {
  readonly vertices: RouteVertex[];
  readonly totalDistanceM: number;
  /** Is the route a closed loop? */
  readonly loop: boolean;
  /** Interpolated lat/lon at a curvilinear distance. */
  positionAt(distanceM: number): GeoPoint;
  /** Smoothed road grade (%) independent of the connected trainer. */
  gradeAt(distanceM: number): number;
  /** Smoothed elevation (m) at a curvilinear distance (optional for fixtures). */
  elevationAt?(distanceM: number): number;
  /** Has the avatar reached the end (non-loop routes only)? */
  finished(distanceM: number): boolean;
}

export interface RiderProfile {
  riderWeightKg: number;
  bikeWeightKg: number;
  /** Coefficient of rolling resistance. Default 0.004 (road). */
  crr: number;
  /** Frontal area × drag coefficient (m²). Default 0.42. */
  cdA: number;
  /** Drivetrain efficiency. Default 0.976. */
  drivetrainEff: number;
  /**
   * Trainer difficulty (0–100%). Scales only the grade sent to the trainer in
   * SIM mode — avatar physics always use the true road grade, so speed is
   * identical for the same power regardless of the setting (Zwift-style).
   * 100 = the trainer reproduces the full gradient; 50 = half feel; 0 = flat.
   */
  trainerDifficultyPercent: number;
}

export const DEFAULT_RIDER: RiderProfile = {
  riderWeightKg: 75,
  bikeWeightKg: 8,
  crr: 0.004,
  cdA: 0.42,
  drivetrainEff: 0.976,
  trainerDifficultyPercent: 100,
};

export type PowerSourceKind = 'trainer' | 'power-meter';

export interface PowerSample {
  watts: number;
  timestamp: number;
}

export interface PowerSource {
  readonly id: string;
  readonly kind: PowerSourceKind;
  latest(): PowerSample | null;
}

export interface PowerArbiter {
  register(src: PowerSource): void;
  unregister(id: string): void;
  /** Power retained at instant `now`, after priority + staleness + smoothing. */
  currentW(now: number): number;
  reset?(): void;
  activeSourceId(now: number): string | null;
}

export type RideStatus = 'idle' | 'riding' | 'paused' | 'finished';

export interface RideState {
  status: RideStatus;
  elapsedMs: number;
  /**
   * Time spent actually moving (ms) — excludes auto-paused standstill.
   * This is the "moving time" shown by Strava-style tools.
   */
  movingTimeMs: number;
  /** True while the ride is auto-paused (no motion, no power). */
  autoPaused: boolean;
  /** Avatar curvilinear position on the route (m). */
  distanceM: number;
  /** Interpolated lat/lon. */
  position: GeoPoint;
  /** Computed avatar speed (km/h). */
  speedKmh: number;
  /** Current grade (%). */
  gradePercent: number;
  /** Power retained by the arbiter (W). */
  powerW: number;
  /** Running average power over moving time (W). */
  avgPowerW: number;
  cadenceRpm?: number;
  heartRateBpm?: number;
  /** Completed loops (loop routes). */
  laps: number;
}

/** Maps use position within the lap. Timers, logs and replays use total distance. */
export function totalRideDistance(s: Pick<RideState, 'laps' | 'distanceM'>, lengthM: number): number {
  return s.laps * lengthM + s.distanceM;
}

export interface RideEngine {
  loadRoute(r: Route): void;
  setRider(p: RiderProfile): void;
  attachPowerArbiter(a: PowerArbiter): void;
  /** Called when a new grade must be pushed to the trainer. */
  onSimulation(cb: (p: SimulationParams) => void): Unsubscribe;
  start(): void;
  pause(): void;
  resume(): void;
  reset(): void;
  /** Advance physics by one time step; returns the new state. */
  tick(dtMs: number): RideState;
  onState(cb: (s: RideState) => void): Unsubscribe;
  getState(): RideState;
}
