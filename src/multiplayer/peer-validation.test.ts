import { describe, it, expect } from 'vitest';
import {
  sanitizePeer,
  sanitizePeers,
  MAX_PEERS_PER_SNAPSHOT,
  MAX_PLAUSIBLE_POWER_W,
  MAX_PEER_NAME_LENGTH,
} from './peer-validation';

const ROUTE_M = 10_000;

describe('sanitizePeer', () => {
  it('accepts a well-formed peer unchanged', () => {
    const p = sanitizePeer(
      { id: 'u1', name: 'Ana', distanceM: 1234, speedKmh: 32.5, powerW: 240, finished: false },
      ROUTE_M,
    );
    expect(p).toEqual({
      id: 'u1',
      name: 'Ana',
      distanceM: 1234,
      speedKmh: 32.5,
      powerW: 240,
      finished: false,
      isBot: undefined,
    });
  });

  it('rejects structurally invalid entries', () => {
    expect(sanitizePeer(null, ROUTE_M)).toBeNull();
    expect(sanitizePeer('str', ROUTE_M)).toBeNull();
    expect(sanitizePeer({ name: 'no id' }, ROUTE_M)).toBeNull();
    expect(sanitizePeer({ id: '' }, ROUTE_M)).toBeNull();
    expect(sanitizePeer({ id: 'x'.repeat(65) }, ROUTE_M)).toBeNull();
  });

  it('clamps distance to the route and rejects teleports past the finish', () => {
    const p = sanitizePeer({ id: 'u1', distanceM: 999_999 }, ROUTE_M);
    expect(p!.distanceM).toBe(ROUTE_M);
  });

  it('clamps implausible power and speed and negative values', () => {
    const p = sanitizePeer(
      { id: 'u1', powerW: 99_999, speedKmh: -5, distanceM: -10 },
      ROUTE_M,
    );
    expect(p!.powerW).toBe(MAX_PLAUSIBLE_POWER_W);
    expect(p!.speedKmh).toBe(0);
    expect(p!.distanceM).toBe(0);
  });

  it('replaces non-finite numbers with zero', () => {
    const p = sanitizePeer({ id: 'u1', distanceM: NaN, speedKmh: Infinity, powerW: 'hax' }, ROUTE_M);
    expect(p!.distanceM).toBe(0);
    expect(p!.speedKmh).toBe(0);
    expect(p!.powerW).toBe(0);
  });

  it('truncates long names and defaults empty names', () => {
    const long = sanitizePeer({ id: 'u1', name: 'x'.repeat(200) }, ROUTE_M);
    expect(long!.name).toHaveLength(MAX_PEER_NAME_LENGTH);
    const empty = sanitizePeer({ id: 'u1', name: '   ' }, ROUTE_M);
    expect(empty!.name).toBe('Rider');
  });
});

describe('sanitizePeers', () => {
  it('returns [] for non-arrays', () => {
    expect(sanitizePeers(undefined, ROUTE_M)).toEqual([]);
    expect(sanitizePeers({ evil: true }, ROUTE_M)).toEqual([]);
  });

  it('caps snapshot size and drops invalid entries', () => {
    const raw: unknown[] = Array.from({ length: MAX_PEERS_PER_SNAPSHOT + 50 }, (_, i) => ({
      id: `u${i}`,
      distanceM: i,
    }));
    raw[3] = null;
    raw[4] = { name: 'no id' };
    const peers = sanitizePeers(raw, ROUTE_M);
    expect(peers.length).toBeLessThanOrEqual(MAX_PEERS_PER_SNAPSHOT);
    expect(peers.every((p) => typeof p.id === 'string')).toBe(true);
  });

  it('collapses duplicate ids (last wins)', () => {
    const peers = sanitizePeers(
      [
        { id: 'dup', distanceM: 100 },
        { id: 'dup', distanceM: 200 },
      ],
      ROUTE_M,
    );
    expect(peers).toHaveLength(1);
    expect(peers[0].distanceM).toBe(200);
  });
});
