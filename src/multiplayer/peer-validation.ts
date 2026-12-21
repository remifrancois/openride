/**
 * Peer message validation — the client never trusts the relay or other peers
 * (docs/engineering/security.md: realtime positions are clamped and
 * range-checked before affecting live standings).
 *
 * Pure functions so they are unit-testable without a socket.
 */

import type { PeerState } from './types';

/** Upper bound on peers accepted per snapshot (matches batch capacity). */
export const MAX_PEERS_PER_SNAPSHOT = 100;
/** Display-name length cap for incoming peers. */
export const MAX_PEER_NAME_LENGTH = 40;
/** Physiological ceiling used to reject absurd power claims (W). */
export const MAX_PLAUSIBLE_POWER_W = 2500;
/** Ceiling used to reject absurd speed claims (km/h). */
export const MAX_PLAUSIBLE_SPEED_KMH = 130;

function finiteOrZero(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Validate and clamp a single incoming peer state. Returns null when the entry
 * is structurally invalid (wrong types / missing id).
 */
export function sanitizePeer(raw: unknown, routeDistanceM: number): PeerState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || p.id.length === 0 || p.id.length > 64) return null;

  const name =
    typeof p.name === 'string' && p.name.trim().length > 0
      ? p.name.trim().slice(0, MAX_PEER_NAME_LENGTH)
      : 'Rider';

  const maxDistance = routeDistanceM > 0 ? routeDistanceM : Number.MAX_SAFE_INTEGER;

  return {
    id: p.id,
    name,
    distanceM: clamp(finiteOrZero(p.distanceM), 0, maxDistance),
    speedKmh: clamp(finiteOrZero(p.speedKmh), 0, MAX_PLAUSIBLE_SPEED_KMH),
    powerW: clamp(finiteOrZero(p.powerW), 0, MAX_PLAUSIBLE_POWER_W),
    finished: p.finished === true && finiteOrZero(p.distanceM) >= maxDistance - 0.001,
    ...(p.finished && finiteOrZero(p.finishMs) > 0 ? { finishMs: finiteOrZero(p.finishMs) } : {}),
    isBot: p.isBot === true ? true : undefined,
  };
}

/**
 * Validate an incoming peers snapshot: must be an array; size-capped; each
 * entry sanitized; duplicate ids collapsed (last write wins).
 */
export function sanitizePeers(raw: unknown, routeDistanceM: number): PeerState[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, PeerState>();
  for (const entry of raw.slice(0, MAX_PEERS_PER_SNAPSHOT)) {
    const peer = sanitizePeer(entry, routeDistanceM);
    if (peer) byId.set(peer.id, peer);
  }
  return Array.from(byId.values());
}
