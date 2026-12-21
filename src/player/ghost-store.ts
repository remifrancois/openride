/**
 * PR ghost — replay your best previous activity on the same route as a grey
 * marker on the map, with a live time gap.
 *
 * The ghost is driven by the ride clock: at elapsed t it sits where you were
 * at t in your fastest previous ride of this route. The gap is expressed in
 * seconds at the *current* distance (positive = you are ahead of your PR).
 */

import { create } from 'zustand';
import { useRideStore } from '@/player/ride-store';
import { useRiderStore } from '@/rider/rider-store';
import { getRepository } from '@/models/repository';
import type { RideSample } from '@/models/types';
import { debug } from '@/debug/logger';

export interface GhostStore {
  /** A ghost is loaded and the ride is replaying it. */
  active: boolean;
  /** Whether the currently loaded route has a completed previous ride. */
  available: boolean;
  /** Title/date of the source ride (for the setup UI). */
  sourceLabel: string | null;
  sourceActivityId: string | null;
  /** Ghost position along the route (m), while active. */
  ghostDistanceM: number | null;
  /** Gap in seconds at your current distance (positive = you're ahead). */
  gapSeconds: number | null;

  /** Check whether a PR exists for a route (called when a route loads). */
  checkAvailability: (routeId: string | undefined) => Promise<void>;
  /** Enable/disable the ghost for the next ride. */
  setEnabled: (on: boolean) => void;
}

let samples: RideSample[] = [];
let enabled = false;
let lookup = 0;
let lapTime = 0;

/** Distance (km) the ghost had covered at elapsed ms t (linear interpolation). */
export function ghostKmAt(sorted: RideSample[], tMs: number): number {
  if (sorted.length === 0) return 0;
  if (tMs <= sorted[0].t) return sorted[0].km;
  const last = sorted[sorted.length - 1];
  if (tMs >= last.t) return last.km;
  // Binary search for the surrounding pair.
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].t <= tMs) lo = mid;
    else hi = mid;
  }
  const a = sorted[lo];
  const b = sorted[hi];
  const span = b.t - a.t;
  const f = span > 0 ? (tMs - a.t) / span : 0;
  return a.km + (b.km - a.km) * f;
}

/** Elapsed ms at which the ghost reached distance km (inverse lookup). */
export function ghostTimeAtKm(sorted: RideSample[], km: number): number {
  if (sorted.length === 0) return 0;
  if (km <= sorted[0].km) return sorted[0].t;
  const last = sorted[sorted.length - 1];
  if (km >= last.km) return last.t;
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].km <= km) lo = mid;
    else hi = mid;
  }
  const a = sorted[lo];
  const b = sorted[hi];
  const span = b.km - a.km;
  const f = span > 0 ? (km - a.km) / span : 0;
  return a.t + (b.t - a.t) * f;
}

export const useGhostStore = create<GhostStore>((set) => ({
  active: false,
  available: false,
  sourceLabel: null,
  sourceActivityId: null,
  ghostDistanceM: null,
  gapSeconds: null,

  async checkAvailability(routeId) {
    const current = ++lookup;
    const ride = useRideStore.getState();
    samples = [];
    enabled = false;
    lapTime = 0;
    set({ available: false, active: false, sourceLabel: null, sourceActivityId: null, ghostDistanceM: null, gapSeconds: null });
    if (!routeId) return;
    const user = useRiderStore.getState().user;
    const repo = getRepository(user.id);
    // Fastest completed previous ride of this route (index carries routeId
    // for new rides; older entries simply don't offer a ghost).
    const candidates = repo
      .listActivities()
      .filter(e => e.routeId === routeId && e.completed && Boolean(e.simulated) === ride.useMock &&
        e.durationMs > 0 && e.distanceKm > 0 && (!ride.totalDistanceM ||
          Math.abs((e.routeDistanceM ?? 0) - ride.totalDistanceM) < 1))
      .sort((a, b) => (a.firstLapMs ?? a.durationMs) - (b.firstLapMs ?? b.durationMs));
    for (const best of candidates) {
      const full = await repo.getActivity(best.id);
      if (current !== lookup) return;
      if (!full || full.samples.length < 2) continue;
      const end = full.samples[full.samples.length - 1];
      if (end.km * 1000 + 1e-4 < ride.totalDistanceM) continue;
      samples = full.samples;
      lapTime = best.firstLapMs ?? best.durationMs;
      set({
        available: true,
        sourceActivityId: best.id,
        sourceLabel: best.title + ' · ' + new Date(best.startedAt).toLocaleDateString() +
          ' · ' + Math.floor(lapTime / 60000) + ':' + String(Math.floor(lapTime / 1000) % 60).padStart(2, '0'),
      });
      debug.info('store', 'PR ghost available for ' + best.id);
      break;
    }
  },

  setEnabled(on) {
    enabled = on && samples.length > 1;
    set({ active: on && samples.length > 1, ghostDistanceM: null, gapSeconds: null });
  },
}));

// Drive the ghost from the ride clock (10 Hz state updates; cheap lookups).
useRideStore.subscribe((s) => {
  if (!enabled || samples.length < 2) return;
  const st = s.rideState;
  if (st.status !== 'riding') return;
  const lap = s.routeLoop && lapTime > 0 ? Math.floor(st.elapsedMs / lapTime) : 0;
  const ghostKm = ghostKmAt(samples, st.elapsedMs - lap * lapTime);
  const ghostTimeHereMs = ghostTimeAtKm(samples, st.distanceM / 1000);
  useGhostStore.setState({
    ghostDistanceM: ghostKm * 1000,
    gapSeconds: Math.round((ghostTimeHereMs + st.laps * lapTime - st.elapsedMs) / 1000),
  });
});
