/**
 * Badge / achievement engine — correlates a rider's collected data (activities,
 * segment efforts, races) into earned badges, and persists a shared profile blob
 * (stats + badges) that the OpenRide `/user` app profile reads.
 */

import { getRepository } from './repository';
import { listEfforts, leaderboard } from '@/segments/segment-store';
import { readJSON, writeJSON } from '@/lib/storage';

export interface ProfileStats {
  totalRides: number;
  totalDistanceKm: number;
  totalElevationM: number;
  totalDurationMs: number;
  totalEnergyKJ: number;
  longestRideKm: number;
  maxPowerW: number;
  bestWkg: number;
  segmentEfforts: number;
  koms: number;
  races: number;
  raceWins: number;
}

export interface EarnedBadge {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: 'distance' | 'climbing' | 'power' | 'segments' | 'racing' | 'milestone';
  earnedAt: string;
}

interface BadgeDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: EarnedBadge['category'];
  test: (s: ProfileStats) => boolean;
}

export const BADGE_DEFS: BadgeDef[] = [
  { id: 'first-ride', name: 'First Ride', description: 'Completed your first ride.', icon: '🚴', category: 'milestone', test: (s) => s.totalRides >= 1 },
  { id: 'rides-10', name: 'Regular', description: 'Completed 10 rides.', icon: '📅', category: 'milestone', test: (s) => s.totalRides >= 10 },
  { id: 'distance-100', name: 'Explorer', description: 'Rode 100 km in total.', icon: '🌍', category: 'distance', test: (s) => s.totalDistanceKm >= 100 },
  { id: 'distance-1000', name: 'Voyager', description: 'Rode 1,000 km in total.', icon: '🏆', category: 'distance', test: (s) => s.totalDistanceKm >= 1000 },
  { id: 'century', name: 'Century', description: 'A single ride of 100 km or more.', icon: '💯', category: 'distance', test: (s) => s.longestRideKm >= 100 },
  { id: 'climber-1000', name: 'Climber', description: 'Climbed 1,000 m in total.', icon: '⛰️', category: 'climbing', test: (s) => s.totalElevationM >= 1000 },
  { id: 'everesting', name: 'Everest', description: 'Climbed 8,848 m in total.', icon: '🏔️', category: 'climbing', test: (s) => s.totalElevationM >= 8848 },
  { id: 'power-house', name: 'Powerhouse', description: 'Hit 500 W in a ride.', icon: '⚡', category: 'power', test: (s) => s.maxPowerW >= 500 },
  { id: 'wkg-4', name: '4 W/kg', description: 'Averaged 4 W/kg in a ride.', icon: '🔥', category: 'power', test: (s) => s.bestWkg >= 4 },
  { id: 'energy-10k', name: 'Furnace', description: 'Burned 10,000 kJ in total.', icon: '🔋', category: 'power', test: (s) => s.totalEnergyKJ >= 10000 },
  { id: 'segment-hunter', name: 'Segment Hunter', description: 'Logged 5 segment efforts.', icon: '🎯', category: 'segments', test: (s) => s.segmentEfforts >= 5 },
  { id: 'kom', name: 'KOM/QOM', description: 'Held the top spot on a segment.', icon: '👑', category: 'segments', test: (s) => s.koms >= 1 },
  { id: 'race-finisher', name: 'Racer', description: 'Finished a multiplayer race.', icon: '🏁', category: 'racing', test: (s) => s.races >= 1 },
  { id: 'race-winner', name: 'Race Winner', description: 'Won a multiplayer race batch.', icon: '🥇', category: 'racing', test: (s) => s.raceWins >= 1 },
];

const RACE_RESULTS_KEY = 'openride-shared:race-results';
const SHARED_PROFILE_KEY = 'openride-shared:profile';

export interface RaceResult {
  userId: string;
  userName: string;
  place: number;
  batchSize: number;
  date: string;
}

export function recordRaceResult(r: RaceResult): void {
  const all = readJSON<RaceResult[]>(RACE_RESULTS_KEY, []);
  all.push(r);
  writeJSON(RACE_RESULTS_KEY, all);
}

export function raceStatsFor(userId: string): { races: number; raceWins: number } {
  const all = readJSON<RaceResult[]>(RACE_RESULTS_KEY, []).filter((r) => r.userId === userId);
  return { races: all.length, raceWins: all.filter((r) => r.place === 1).length };
}

/**
 * Aggregate all data channels into a single stats object.
 *
 * Reads only the activity index (schema v2 denormalizes energy/max power/W-kg
 * into each entry), so cost is O(rides) on small entries — never the per-second
 * sample arrays. Entries written before v2 lack those fields and fall back to a
 * one-time full-activity read.
 */
export function computeProfileStats(userId: string): ProfileStats {
  const repo = getRepository(userId);
  const index = repo.listActivities().filter((ride) => !ride.simulated);

  let totalDistanceKm = 0;
  let totalElevationM = 0;
  let totalDurationMs = 0;
  let totalEnergyKJ = 0;
  let longestRideKm = 0;
  let maxPowerW = 0;
  let bestWkg = 0;

  for (const entry of index) {
    totalDistanceKm += entry.distanceKm;
    totalElevationM += entry.elevationGainM;
    totalDurationMs += entry.durationMs;
    longestRideKm = Math.max(longestRideKm, entry.distanceKm);
    if (entry.energyKJ !== undefined && entry.maxPowerW !== undefined) {
      totalEnergyKJ += entry.energyKJ;
      maxPowerW = Math.max(maxPowerW, entry.maxPowerW);
      if (entry.avgWattsPerKg) bestWkg = Math.max(bestWkg, entry.avgWattsPerKg);
    } else {
      // Legacy (pre-v2) index entry — its blob is by definition still in
      // localStorage (pre-dates the IndexedDB layout), so the sync read works.
      const full = repo.getActivityLegacySync(entry.id);
      if (full) {
        totalEnergyKJ += full.summary.energyKJ;
        maxPowerW = Math.max(maxPowerW, full.summary.maxPowerW);
        if (full.summary.avgWattsPerKg) bestWkg = Math.max(bestWkg, full.summary.avgWattsPerKg);
      }
    }
  }

  const efforts = listEfforts().filter((e) => e.userId === userId && !e.simulated);
  // Count segments where this user currently holds the KOM.
  const segmentIds = Array.from(new Set(efforts.map((e) => e.segmentId)));
  let koms = 0;
  for (const sid of segmentIds) {
    const top = leaderboard(sid)[0];
    if (top && top.effort.userId === userId) koms++;
  }

  // New results live with the activity so a deletion removes its result.
  const legacy = raceStatsFor(userId);
  const completed = index.filter(e => (e.raceResult?.batchSize ?? 0) > 1);
  const races = legacy.races + completed.length;
  const raceWins = legacy.raceWins + completed.filter(e => e.raceResult?.place === 1).length;

  return {
    totalRides: index.length,
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    totalElevationM: Math.round(totalElevationM),
    totalDurationMs,
    totalEnergyKJ: Math.round(totalEnergyKJ),
    longestRideKm: Math.round(longestRideKm * 10) / 10,
    maxPowerW,
    bestWkg: Math.round(bestWkg * 100) / 100,
    segmentEfforts: efforts.length,
    koms,
    races,
    raceWins,
  };
}

export function evaluateBadges(stats: ProfileStats): BadgeDef[] {
  return BADGE_DEFS.filter((b) => b.test(stats));
}

export interface SharedProfile {
  userId: string;
  userName: string;
  stats: ProfileStats;
  badges: EarnedBadge[];
  updatedAt: string;
}

export function getSharedProfile(): SharedProfile | null {
  return readJSON<SharedProfile | null>(SHARED_PROFILE_KEY, null);
}

/**
 * Recompute stats + badges for a user and persist the shared profile blob
 * (preserving each badge's original earnedAt). Returns the profile.
 */
export function refreshBadges(userId: string, userName: string): SharedProfile {
  const stats = computeProfileStats(userId);
  const earnedDefs = evaluateBadges(stats);

  const riderKey = SHARED_PROFILE_KEY + ':' + userId;
  const prev = readJSON<SharedProfile | null>(riderKey, null) ?? getSharedProfile();
  const prevBadges = prev && prev.userId === userId ? prev.badges : [];
  const prevMap = new Map(prevBadges.map((b) => [b.id, b.earnedAt]));
  const now = new Date().toISOString();

  const badges: EarnedBadge[] = earnedDefs.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    icon: d.icon,
    category: d.category,
    earnedAt: prevMap.get(d.id) ?? now,
  }));

  const profile: SharedProfile = { userId, userName, stats, badges, updatedAt: now };
  writeJSON(riderKey, profile);
  writeJSON(SHARED_PROFILE_KEY, profile);
  return profile;
}
