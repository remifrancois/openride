import { expect, it } from 'vitest';
import { decodeHeights, heightAt, tileAt } from './heightmap';
import { bearing, projection } from './terrain-scene';

it('decodes Terrarium to quarter metres and interpolates north to south', () => {
  const z = decodeHeights(new Uint8ClampedArray([127, 255, 0, 255, 128, 1, 0, 255, 128, 2, 64, 255, 128, 3, 192, 255]));
  expect([...z]).toEqual([-4, 4, 9, 15]);
  expect(heightAt({ world: 2, left: 0, top: 0, width: 2, height: 2, z }, .5, .5)).toBe(1.5);
  expect(tileAt(0, 0)).toEqual([2048, 2048]);
});

it('projects peaks above the ground and turns the camera toward the road', () => {
  const grid = { world: 1048576, left: 524287, top: 524287, width: 3, height: 3, z: new Int16Array(9) };
  const camera = { center: [0, 0] as [number, number], yaw: 0, tilt: 40, range: 450 };
  const { screen } = projection(grid, camera, 1000, 600);
  expect(screen(1, 1).x).toBe(500);
  expect(screen(1, 1, 100).y).toBeLessThan(screen(1, 1).y);
  expect(screen(1, 0).depth).toBeGreaterThan(screen(1, 1).depth);
  const yaw = bearing([0, 0], [1, 0]);
  expect(projection(grid, { ...camera, yaw }, 1000, 600).screen(2, 1).x).toBeCloseTo(500);
});
