import { describe, expect, it } from 'vitest';
import { visibleTiles } from './street-tiles';
import { project } from './terrain';

describe('street map without WebGL', () => {
  it('aligns route and tile coordinates for a long east-west route', () => {
    const start = project(2.35, 48.86), end = project(-1.51, 48.64);
    const world = 810 / (start[0] - end[0]);
    const left = 140 - end[0] * world, top = 255 - start[1] * world;
    const tiles = visibleTiles(1090, 504, world, left, top);
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.length).toBeLessThan(40);
    for (const [x, y] of [start, end]) {
      const tile = tiles.find(({style: r}) => left + x * world >= r.left && left + x * world < r.left + r.width &&
        top + y * world >= r.top && top + y * world < r.top + r.height);
      const n = 2 ** Math.round(Math.log2(world / 256));
      expect(tile?.url).toContain('/' + Math.floor(x * n) + '/' + Math.floor(y * n));
    }
  });

  it('requests nothing until the viewport exists and clips to the world edges', () => {
    expect(visibleTiles(0, 0, 20000, 0, 0)).toEqual([]);
    expect(visibleTiles(500, 300, 256, 0, 0)).toHaveLength(1);
  });
});
