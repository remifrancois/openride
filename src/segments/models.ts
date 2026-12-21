/**
 * Segment models — Strava-like segments defined as a distance range on a route,
 * with per-user efforts and a cross-rider leaderboard.
 */

export interface SegmentDef {
  id: string;
  name: string;
  /** Route this segment lives on (matches Activity.routeId / demo route id). */
  routeId: string;
  routeName?: string;
  startM: number;
  endM: number;
  distanceM: number;
  category?: 'sprint' | 'climb' | 'rolling';
}

export interface SegmentEffort {
  id: string;
  segmentId: string;
  userId: string;
  userName: string;
  activityId: string;
  timeMs: number;
  avgPowerW: number;
  avgSpeedKmh: number;
  date: string; // ISO
  lap?: number;
  simulated?: boolean;
}

export interface LeaderboardRow {
  rank: number;
  effort: SegmentEffort;
  /** True for the fastest overall (KOM/QOM). */
  isKom: boolean;
}
