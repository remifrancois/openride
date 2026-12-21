/**
 * Segment store — a shared (cross-user, device-local) catalog of segments and
 * efforts, plus leaderboard computation and effort detection from ride samples.
 *
 * Unlike the per-user activity repository, this store is intentionally NOT
 * namespaced per user, so efforts from every local rider aggregate into one
 * leaderboard ("leaderboard by user"). It maps cleanly onto the future cloud API.
 *
 * Scale notes (mirrors docs/engineering/database.md):
 * - Efforts are partitioned per segment (one key per segment), so recording an
 *   effort rewrites only that segment's list — never a global array. This is the
 *   localStorage analogue of the `segment_efforts(segment_id, …)` table.
 * - Each segment's list is capped: every rider's PR is always kept, and the
 *   remainder is the most recent history up to `MAX_EFFORTS_PER_SEGMENT`.
 * - A legacy single-key layout (pre-v2) is migrated transparently on first read.
 */

import type { RideSample } from '@/models/types';
import { generateId } from '@/lib/id';
import { readJSON, writeJSON, writeJSONChecked, removeItem, listKeys } from '@/lib/storage';
import type { SegmentDef, SegmentEffort, LeaderboardRow } from './models';

const DEFS_KEY = 'openride-shared:segments';
/** Legacy (v1) aggregate key — migrated to per-segment keys on first access. */
const LEGACY_EFFORTS_KEY = 'openride-shared:segment-efforts';
const EFFORTS_PREFIX = 'openride-shared:segment-efforts:v2:';

/** Cap per segment; PRs are always retained, then most-recent history. */
export const MAX_EFFORTS_PER_SEGMENT = 500;

function effortsKey(segmentId: string): string {
  return `${EFFORTS_PREFIX}${segmentId}`;
}

// ---- Segment definitions -------------------------------------------------

/** Default segments seeded for the built-in demo routes. */
export const SEED_SEGMENTS: SegmentDef[] = [
  { id: 'alpe-ramps', name: 'Lower ramps', routeId: 'alpe', routeName: 'Alpe d’Huez', startM: 0, endM: 1500, distanceM: 1500, category: 'climb' },
  { id: 'alpe-hairpins', name: 'The switchbacks', routeId: 'alpe', routeName: 'Alpe d’Huez', startM: 5200, endM: 7200, distanceM: 2000, category: 'climb' },
  { id: 'alpe-finale', name: 'Resort approach', routeId: 'alpe', routeName: 'Alpe d’Huez', startM: 11000, endM: 12500, distanceM: 1500, category: 'climb' },
  { id: 'park-sprint', name: 'East Drive sprint', routeId: 'central-park', routeName: 'Central Park Loop', startM: 500, endM: 1500, distanceM: 1000, category: 'sprint' },
  { id: 'park-hill', name: 'Harlem Hill', routeId: 'central-park', routeName: 'Central Park Loop', startM: 4510, endM: 5480, distanceM: 970, category: 'climb' },
  { id: 'park-west', name: 'West Drive', routeId: 'central-park', routeName: 'Central Park Loop', startM: 5900, endM: 8350, distanceM: 2450, category: 'rolling' },
  { id: 'coast-north', name: 'Coastal rise', routeId: 'coastal', routeName: 'Big Sur Coast', startM: 2500, endM: 3700, distanceM: 1200, category: 'climb' },
  { id: 'coast-bridge', name: 'Bridge approach', routeId: 'coastal', routeName: 'Big Sur Coast', startM: 7430, endM: 8500, distanceM: 1070, category: 'climb' },
  { id: 'lake-kilo', name: 'Lakeside kilometre', routeId: 'annecy', routeName: 'Lac d’Annecy', startM: 200, endM: 1200, distanceM: 1000, category: 'sprint' },
  { id: 'lake-duingt', name: 'Duingt approach', routeId: 'annecy', routeName: 'Lac d’Annecy', startM: 7200, endM: 10500, distanceM: 3300, category: 'rolling' },
  { id: 'maas-sprint', name: 'Maas 500', routeId: 'rotterdam', routeName: 'Maas Sprint', startM: 300, endM: 800, distanceM: 500, category: 'sprint' },
];

export function seedSegments(): void {
  listSegments();
}

export function listSegments(): SegmentDef[] {
  const defs = readJSON<SegmentDef[]>(DEFS_KEY, []);
  // Preserve old times while keeping them separate from the updated road geometry.
  const legacy = ['seg-alpe-lower', 'seg-cp-sprint', 'seg-coastal-climb'];
  let migrated = false;
  for (const def of defs) {
    if (legacy.includes(def.id) && !def.routeId.startsWith('legacy-')) {
      def.routeId = 'legacy-' + def.routeId;
      migrated = true;
    }
  }
  const ids = new Set(defs.map(s => s.id));
  const missing = SEED_SEGMENTS.filter(s => !ids.has(s.id));
  if (migrated || missing.length) {
    defs.push(...missing);
    writeJSON(DEFS_KEY, defs);
  }
  return defs;
}

export function segmentsForRoute(routeId: string): SegmentDef[] {
  return listSegments().filter((s) => s.routeId === routeId).sort((a, b) => a.startM - b.startM);
}

export function getSegment(id: string): SegmentDef | undefined {
  return listSegments().find((s) => s.id === id);
}

export function saveSegment(def: SegmentDef): void {
  const defs = listSegments().filter((d) => d.id !== def.id);
  if (!Number.isFinite(def.startM) || !Number.isFinite(def.endM) || def.startM < 0 ||
      def.endM <= def.startM || !def.name.trim()) throw new Error('Invalid segment boundaries.');
  defs.push({ ...def, distanceM: def.endM - def.startM });
  if (!writeJSONChecked(DEFS_KEY, defs)) throw new Error('Could not save this segment.');
}

// ---- Efforts + leaderboard ----------------------------------------------

/** One-time migration of the legacy aggregate array into per-segment keys. */
function migrateLegacyEfforts(): void {
  const legacy = readJSON<SegmentEffort[] | null>(LEGACY_EFFORTS_KEY, null);
  if (!legacy) return;
  const bySegment = new Map<string, SegmentEffort[]>();
  for (const e of legacy) {
    if (!e?.segmentId) continue;
    const list = bySegment.get(e.segmentId) ?? [];
    list.push(e);
    bySegment.set(e.segmentId, list);
  }
  for (const [segmentId, list] of bySegment) {
    const existing = readJSON<SegmentEffort[]>(effortsKey(segmentId), []);
    const ids = new Set(existing.map(e => e.id));
    if (!writeJSONChecked(effortsKey(segmentId), existing.concat(list.filter(e => !ids.has(e.id))))) return;
  }
  removeItem(LEGACY_EFFORTS_KEY);
}

function effortsForSegment(segmentId: string): SegmentEffort[] {
  migrateLegacyEfforts();
  return readJSON<SegmentEffort[]>(effortsKey(segmentId), []);
}

/**
 * List efforts for one segment, or across all segments when omitted.
 * Prefer passing a segmentId — the cross-segment scan is for profile/detail
 * views with modest local data volumes.
 */
export function listEfforts(segmentId?: string): SegmentEffort[] {
  migrateLegacyEfforts();
  if (segmentId) return effortsForSegment(segmentId);
  const out: SegmentEffort[] = [];
  for (const k of listKeys(EFFORTS_PREFIX)) {
    out.push(...readJSON<SegmentEffort[]>(k, []));
  }
  return out;
}

/**
 * Keep the list bounded: every rider's PR is always retained; the remaining
 * budget holds the most recent efforts.
 */
export function pruneEfforts(all: SegmentEffort[], max = MAX_EFFORTS_PER_SEGMENT): SegmentEffort[] {
  if (all.length <= max) return all;
  const prIds = new Set<string>();
  const bestByUser = new Map<string, SegmentEffort>();
  for (const e of all) {
    const key = e.userId + (e.simulated ? '-demo' : '-sensor');
    const prev = bestByUser.get(key);
    if (!prev || e.timeMs < prev.timeMs) bestByUser.set(key, e);
  }
  for (const e of bestByUser.values()) prIds.add(e.id);

  const prs = all.filter((e) => prIds.has(e.id));
  const rest = all
    .filter((e) => !prIds.has(e.id))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, Math.max(0, max - prs.length));
  // Preserve chronological order for the retained set.
  const keep = new Set([...prs, ...rest].map((e) => e.id));
  return all.filter((e) => keep.has(e.id));
}

export function addEffort(effort: SegmentEffort): void {
  const all = effortsForSegment(effort.segmentId);
  if (all.some(e => e.id === effort.id)) return;
  all.push(effort);
  if (!writeJSONChecked(effortsKey(effort.segmentId), pruneEfforts(all))) {
    throw new Error('Could not save segment efforts. Storage is unavailable.');
  }
}

export function deleteEffortsForActivity(userId: string, activityId: string): void {
  migrateLegacyEfforts();
  for (const key of listKeys(EFFORTS_PREFIX)) {
    const all = readJSON<SegmentEffort[]>(key, []);
    const keep = all.filter(e => e.userId !== userId || e.activityId !== activityId);
    if (keep.length === all.length) continue;
    if (keep.length === 0) removeItem(key);
    else if (!writeJSONChecked(key, keep)) throw new Error('Could not update segment history.');
  }
}

/**
 * Leaderboard: each rider's PR (best time) only, ranked ascending. Rank 1 = KOM.
 */
export function leaderboard(segmentId: string, simulated = false): LeaderboardRow[] {
  const efforts = effortsForSegment(segmentId).filter(e => Boolean(e.simulated) === simulated);
  const bestByUser = new Map<string, SegmentEffort>();
  for (const e of efforts) {
    const prev = bestByUser.get(e.userId);
    if (!prev || e.timeMs < prev.timeMs) bestByUser.set(e.userId, e);
  }
  const sorted = Array.from(bestByUser.values()).sort((a, b) => a.timeMs - b.timeMs);
  return sorted.map((effort, i) => ({ rank: i + 1, effort, isKom: i === 0 }));
}

// ---- Effort detection ----------------------------------------------------

export interface EffortContext {
  userId: string;
  userName: string;
  activityId: string;
  date: string;
  simulated?: boolean;
  lapLengthM?: number;
}

/**
 * Detect efforts for the given segments from a ride's samples. An effort is
 * recorded when the ride covers a segment's [startM, endM] distance range.
 * Time is interpolated at the range boundaries; power/speed are averaged inside.
 */
export function detectEfforts(
  segments: SegmentDef[],
  samples: RideSample[],
  ctx: EffortContext,
): SegmentEffort[] {
  const out: SegmentEffort[] = [];
  if (samples.length < 2) return out;

  const lastM = samples[samples.length - 1].km * 1000;
  const length = ctx.lapLengthM ?? 0;
  for (const seg of segments) {
    if (seg.startM < 0 || seg.endM <= seg.startM || (length && seg.endM > length + 1e-6)) continue;
    const count = length > 0 ? Math.floor((lastM - seg.endM + 1e-6) / length) + 1 : 1;
    for (let lap = 0; lap < count; lap++) {
      const startM = seg.startM + lap * length;
      const endM = seg.endM + lap * length;
      const enter = crossing(samples, startM);
      const exit = crossing(samples, endM);
      if (!enter || !exit || exit.t <= enter.t) continue;
      const timeMs = exit.t - enter.t;
      // Include partial intervals at both ends, even for a short sprint
      // between two sample times. Never average all laps together.
      let work = 0;
      let previous: Pick<RideSample, 't' | 'watts'> = enter;
      for (let i = enter.next; i <= exit.next; i++) {
        const point = i === exit.next ? exit : samples[i];
        work += (point.t - previous.t) * (point.watts + previous.watts) * 0.5;
        previous = point;
      }
      out.push({
        id: generateId('eff'),
        segmentId: seg.id,
        userId: ctx.userId,
        userName: ctx.userName,
        activityId: ctx.activityId,
        lap: lap + 1,
        simulated: ctx.simulated,
        timeMs,
        avgPowerW: Math.round(work / timeMs),
        avgSpeedKmh: Math.round((endM - startM) * 36000 / timeMs) / 10,
        date: ctx.date,
      });
    }
  }
  return out.sort((a, b) => (a.lap ?? 1) - (b.lap ?? 1));
}

/** First crossing on a cumulative distance trace. Reject incomplete ranges. */
function crossing(samples: RideSample[], distanceM: number) {
  const km = distanceM / 1000;
  const last = samples.length - 1;
  if (last < 0 || samples[0].km > km + 1e-9 || samples[last].km < km - 1e-9) return null;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].km < km - 1e-9) lo = mid + 1;
    else hi = mid;
  }
  const b = samples[lo];
  const a = samples[Math.max(0, lo - 1)];
  const f = b.km === a.km ? 0 : Math.min(1, Math.max(0, (km - a.km) / (b.km - a.km)));
  return { next: lo, t: a.t + f * (b.t - a.t), watts: a.watts + f * (b.watts - a.watts) };
}

export function timeAtDistance(samples: RideSample[], distanceM: number): number | undefined {
  return crossing(samples, distanceM)?.t;
}

/** Record all detected efforts for a ride, returning the ones stored. */
export function recordEffortsForRide(
  routeId: string,
  samples: RideSample[],
  ctx: EffortContext,
): SegmentEffort[] {
  const segs = segmentsForRoute(routeId);
  const efforts = detectEfforts(segs, samples, ctx);
  for (const e of efforts) addEffort(e);
  return efforts;
}
