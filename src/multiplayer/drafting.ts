/**
 * Drafting model — riding close behind another rider reduces aerodynamic drag.
 *
 * Pure function of the gap to riders ahead, so it is unit-testable without an
 * engine or a socket. Numbers follow the common indoor-sim convention:
 * ~30% CdA reduction in a perfect wheel, fading linearly to nothing at
 * DRAFT_MAX_GAP_M, slightly deeper when multiple riders are ahead in range
 * (a small paceline bonus), floored at MIN_FACTOR.
 */

import type { PeerState } from './types';

/** Gap (m) at or below which the draft effect is maximal. */
export const DRAFT_FULL_GAP_M = 3;
/** Gap (m) beyond which there is no draft at all. */
export const DRAFT_MAX_GAP_M = 12;
/** CdA multiplier in a perfect single-rider draft. */
export const DRAFT_FULL_FACTOR = 0.7;
/** Extra multiplier per additional rider ahead in range (paceline). */
export const EXTRA_RIDER_FACTOR = 0.97;
/** Hard floor on the combined factor. */
export const MIN_FACTOR = 0.62;

/**
 * CdA multiplier for a rider at `selfDistanceM`, given the current peer
 * snapshot. 1 = no draft.
 */
export function draftFactor(selfDistanceM: number, peers: PeerState[]): number {
  if (!Number.isFinite(selfDistanceM) || peers.length === 0) return 1;

  let nearestGap = Infinity;
  let ridersInRange = 0;
  for (const p of peers) {
    if (p.finished) continue;
    const gap = p.distanceM - selfDistanceM;
    if (gap <= 0 || gap > DRAFT_MAX_GAP_M) continue; // only riders ahead, in range
    ridersInRange++;
    if (gap < nearestGap) nearestGap = gap;
  }
  if (ridersInRange === 0) return 1;

  // Base factor from the nearest wheel: full draft up close, fading to 1.
  const t =
    nearestGap <= DRAFT_FULL_GAP_M
      ? 0
      : (nearestGap - DRAFT_FULL_GAP_M) / (DRAFT_MAX_GAP_M - DRAFT_FULL_GAP_M);
  let factor = DRAFT_FULL_FACTOR + (1 - DRAFT_FULL_FACTOR) * t;

  // Paceline bonus for additional bodies ahead.
  for (let i = 1; i < ridersInRange; i++) factor *= EXTRA_RIDER_FACTOR;

  return Math.max(MIN_FACTOR, Math.min(1, factor));
}
