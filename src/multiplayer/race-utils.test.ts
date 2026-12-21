import { describe, it, expect } from 'vitest';
import { assignBatch, computeStandings, placeOf } from './race-utils';
import type { PeerState } from './types';

function peer(id: string, distanceM: number, over: Partial<PeerState> = {}): PeerState {
  return { id, name: id, distanceM, speedKmh: 30, powerW: 200, finished: false, ...over };
}

describe('assignBatch', () => {
  it('fills batches of up to the capacity', () => {
    expect(assignBatch(0, 100)).toBe(0);
    expect(assignBatch(99, 100)).toBe(0);
    expect(assignBatch(100, 100)).toBe(1); // 101st rider → batch 2
    expect(assignBatch(250, 100)).toBe(2);
  });
});

describe('computeStandings', () => {
  it('ranks self + peers by distance descending with gaps', () => {
    const self = peer('me', 800);
    const peers = [peer('a', 1000), peer('b', 600), peer('c', 900)];
    const rows = computeStandings(self, peers);
    expect(rows.map((r) => r.peer.id)).toEqual(['a', 'c', 'me', 'b']);
    expect(rows[0].gapM).toBe(0);
    expect(rows[2].isSelf).toBe(true);
    expect(rows[2].gapM).toBe(200); // 1000 - 800
    expect(rows[0].place).toBe(1);
  });

  it('handles no self (spectator)', () => {
    const rows = computeStandings(null, [peer('a', 500), peer('b', 700)]);
    expect(rows[0].peer.id).toBe('b');
    expect(rows.every((r) => !r.isSelf)).toBe(true);
  });

  it('dedupes self if also present in peers', () => {
    const self = peer('me', 500);
    const rows = computeStandings(self, [peer('me', 400), peer('x', 300)]);
    expect(rows.filter((r) => r.peer.id === 'me')).toHaveLength(1);
    expect(rows.find((r) => r.peer.id === 'me')!.peer.distanceM).toBe(500);
  });
});

describe('placeOf', () => {
  it('returns the 1-based place of the rider', () => {
    const self = peer('me', 950);
    const peers = [peer('a', 1000), peer('b', 900)];
    expect(placeOf('me', self, peers)).toBe(2);
  });
});
