import { describe, it, expect } from 'vitest';
import { makeSectors, SegmentTracker } from './segments';

describe('makeSectors', () => {
  it('divides a route into equal sectors', () => {
    const s = makeSectors(300, 3);
    expect(s).toHaveLength(3);
    expect(s[0]).toMatchObject({ startM: 0, endM: 100 });
    expect(s[2]).toMatchObject({ startM: 200, endM: 300 });
  });

  it('returns nothing for a zero-length route', () => {
    expect(makeSectors(0, 3)).toHaveLength(0);
  });
});

describe('SegmentTracker', () => {
  it('reports active segment progress and elapsed time', () => {
    const t = new SegmentTracker(makeSectors(300, 3));
    const a = t.update(50, 5000); // inside sector 1 (0-100), entered at 5000
    expect(a?.segment.id).toBe('sector-1');
    const b = t.update(75, 7500);
    expect(b?.progress).toBeCloseTo(0.75, 5);
    expect(b?.elapsedMs).toBe(2500);
  });

  it('records a result and a personal best when a segment completes', () => {
    const t = new SegmentTracker(makeSectors(300, 3));
    t.update(10, 0); // enter sector 1 at t=0
    t.update(50, 5000);
    t.update(110, 10000); // past sector 1 end -> completes in 10 s
    const res = t.results.find((r) => r.segment.id === 'sector-1');
    expect(res?.timeMs).toBe(10000);
    expect(res?.isPB).toBe(true);
    expect(t.personalBest('sector-1')).toBe(10000);
  });
});
