/**
 * Pure race helpers — batch assignment and live standings computation.
 */

import type { PeerState } from './types';

/** Which batch a rider joins given their 0-based join order and batch capacity. */
export function assignBatch(joinOrder: number, capacityPerBatch: number): number {
  if (capacityPerBatch <= 0) return 0;
  return Math.floor(joinOrder / capacityPerBatch);
}

export interface StandingRow {
  place: number;
  peer: PeerState;
  isSelf: boolean;
  /** Metres behind the leader (0 for the leader). */
  gapM: number;
}

/**
 * Live standings: self + peers ranked by distance covered (desc). Finished
 * riders always rank ahead of un-finished riders at the same distance is not
 * modelled; distance ordering is sufficient for a fixed-length race.
 */
export function computeStandings(self: PeerState | null, peers: PeerState[]): StandingRow[] {
  const all = self ? [self, ...peers.filter((p) => p.id !== self.id)] : peers.slice();
  all.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) {
      const byTime = (a.finishMs ?? Infinity) - (b.finishMs ?? Infinity);
      if (byTime) return byTime;
      return a.id.localeCompare(b.id);
    }
    return b.distanceM - a.distanceM;
  });
  const leader = all[0];
  return all.map((peer, i) => ({
    place: i + 1,
    peer,
    isSelf: self != null && peer.id === self.id,
    gapM: leader ? Math.max(0, leader.distanceM - peer.distanceM) : 0,
  }));
}

/** Your finishing place among the batch (1-based), by distance. */
export function placeOf(selfId: string, self: PeerState | null, peers: PeerState[]): number {
  return computeStandings(self, peers).findIndex((r) => r.peer.id === selfId) + 1;
}
