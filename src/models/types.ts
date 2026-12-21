/**
 * OpenRide core data models.
 *
 * These are the persisted domain entities for the ride player: the signed-in
 * user, paired devices, rides (sessions), the per-sample telemetry recorded
 * during a ride, the computed activity summary, and saved routes.
 *
 * They are storage-agnostic; see `repository.ts` for the persistence layer.
 */

import type { GeoPoint } from '@/ride-engine/types';

export type ISODateString = string;

/** The local rider (provisioned on first launch; see src/rider/rider-store.ts). */
export interface UserProfile {
  id: string; // local rider id (stable across sessions)
  email: string;
  name: string;
  /** Performance profile used by the physics model. */
  ftpWatts?: number;
  riderWeightKg: number;
  bikeWeightKg: number;
  /** Trainer difficulty (0–100): scales the felt SIM grade, not the physics. */
  trainerDifficultyPercent?: number;
  units: 'metric' | 'imperial';
  createdAt: ISODateString;
}

export type DeviceProtocol = 'ble-ftms' | 'ant-fec' | 'ble-cps' | 'ble-hrs' | 'ble-csc' | 'mock';

/** A device the rider has paired at least once. */
export interface DeviceRecord {
  id: string;
  name: string;
  protocol: DeviceProtocol;
  kind: 'trainer' | 'power-meter' | 'heart-rate' | 'cadence' | 'speed';
  lastConnectedAt?: ISODateString;
  capabilities?: {
    power: boolean;
    cadence: boolean;
    simulation: boolean;
    erg: boolean;
    maxGradePercent: number;
  };
}

/**
 * One recorded telemetry sample during a ride. Captured at ~1 Hz.
 * Contains everything the spec asks to register: watts, km, speed, velocity,
 * cadence, hr, grade, elevation, and geographic position.
 */
export interface RideSample {
  /** Milliseconds since ride start. */
  t: number;
  /** Engine clock above the moving threshold, when known. */
  movingTimeMs?: number;
  /** Instantaneous power (W). */
  watts: number;
  /** Cumulative distance (km). */
  km: number;
  /** Speed (km/h). */
  speedKmh: number;
  /** Velocity (m/s) — the physics primitive. */
  velocityMps: number;
  /** Cadence (rpm), if available. */
  cadenceRpm?: number;
  /** Heart rate (bpm), if available. */
  heartRateBpm?: number;
  /** Grade (%). */
  gradePercent: number;
  /** Elevation (m). */
  elevationM: number;
  /** Geographic position at this sample. */
  position: GeoPoint;
}

/** A per-kilometre split. */
export interface KmSplit {
  km: number; // split index (1-based)
  timeMs: number;
  avgPowerW: number;
  avgSpeedKmh: number;
  elevationGainM: number;
}

/** Aggregate statistics computed from the samples. */
export interface ActivitySummary {
  distanceKm: number;
  durationMs: number;
  movingTimeMs: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  avgPowerW: number;
  maxPowerW: number;
  normalizedPowerW: number;
  avgCadenceRpm?: number;
  maxCadenceRpm?: number;
  avgHeartRateBpm?: number;
  maxHeartRateBpm?: number;
  elevationGainM: number;
  elevationLossM: number;
  minElevationM: number;
  maxElevationM: number;
  avgGradePercent: number;
  maxGradePercent: number;
  energyKJ: number;
  caloriesKcal: number;
  /** Average power-to-weight (W/kg). */
  avgWattsPerKg?: number;
  /** NP / avg power. */
  variabilityIndex?: number;
  /** NP / avg HR. */
  efficiencyFactor?: number;
  /** Work done above FTP (kJ). */
  workAboveFtpKJ?: number;
  /** Seconds in each Coggan power zone (Z1..Z7). */
  powerZonesSec?: number[];
  /** Seconds in each HR zone (Z1..Z5). */
  hrZonesSec?: number[];
  /** Per-kilometre splits. */
  splits?: KmSplit[];
  /** Training Stress Score (needs FTP). */
  tss?: number;
  /** Intensity Factor. */
  intensityFactor?: number;
}

export type RideMode = 'free-ride' | 'route' | 'workout';

/** A completed (or in-progress) ride, saved as an activity. */
export interface ActivityContext {
  /** Older rides did not distinguish a manual stop from a finish. */
  completed?: boolean;
  simulated?: boolean;
  routeDistanceM?: number;
  laps?: number;
  firstLapMs?: number;
  terrain?: 'bundled' | 'gpx' | 'network' | 'flat';
  workoutName?: string;
  raceResult?: { place: number; batchSize: number; kind: 'local' | 'ws' };
}

export interface Activity extends ActivityContext {
  /** FTP at recording time, independent of later profile changes. */
  ftpWatts?: number;
  id: string;
  userId: string;
  title: string;
  mode: RideMode;
  startedAt: ISODateString;
  endedAt?: ISODateString;
  summary: ActivitySummary;
  samples: RideSample[];
  /** The route geometry ridden ([lon,lat] pairs) for the map trace. */
  routeCoords: Array<[number, number]>;
  /** Source route reference, if ridden from a saved route. */
  routeId?: string;
  routeName?: string;
  location?: string;
  deviceIds: string[];
}

/** Editable control points are kept separately from the computed road. */
export interface Itinerary {
  stops: (GeoPoint & { name?: string })[];
  avoid: (GeoPoint & { radius: number })[];
  profile: 'fastbike' | 'trekking' | 'direct';
  loop: boolean;
}

/** A saved route the rider can ride again. */
export interface StoredRoute {
  itinerary?: Itinerary;
  id: string;
  name: string;
  location?: string;
  loop: boolean;
  points: GeoPoint[];
  elevations?: number[];
  terrain?: ActivityContext['terrain'];
  distanceM: number;
  elevationGainM: number;
  createdAt: ISODateString;
  /** How the route was created. */
  source: 'demo' | 'destination-search' | 'gpx-import' | 'drawn';
}

/** Lightweight index entry for listing activities without loading samples. */
export interface ActivityIndexEntry extends ActivityContext {
  id: string;
  title: string;
  mode: RideMode;
  startedAt: ISODateString;
  distanceKm: number;
  durationMs: number;
  elevationGainM: number;
  avgPowerW: number;
  /** Denormalized aggregates (schema v2+) so stats never deserialize samples. */
  maxPowerW?: number;
  energyKJ?: number;
  avgWattsPerKg?: number;
  location?: string;
  /** Route this ride was on (demo route id) — powers PR-ghost lookup. */
  routeId?: string;
}
