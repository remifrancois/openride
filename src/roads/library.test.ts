import { expect, it } from 'vitest';
import { routeFromTrack, validHeight } from '@/elevation/elevation';
import { elevationGainLoss } from '@/models/activity-stats';
import { haversine } from '@/ride-engine/math';
import { countries, readRoad, roadById, roads } from './library';

it('lists all 66 reference roads once across 15 countries', () => {
  expect(roadById.size).toBe(66);
  expect(roads).toHaveLength(66);
  const counts = Object.keys(countries).map(c => roads.filter(r => r.country === c).length);
  expect(counts).toEqual([2, 3, 1, 16, 14, 1, 2, 2, 2, 1, 1, 9, 3, 4, 5]);
});

it.each(roads)('matches the playable geometry and profile for $name', async row => {
  const d = await readRoad(row.id);
  expect(d.elevations?.length).toBe(d.points.length);
  expect(d.elevations?.every(validHeight)).toBe(true);
  expect(d.points.length).toBeGreaterThan(15);
  expect(d.points.every((p, i, points) => !i || haversine(points[i - 1], p) < 5000)).toBe(true);
  if (d.loop) expect(d.points.at(-1)).toEqual(d.points[0]);
  const course = routeFromTrack(d.points, d.elevations, d.loop);
  expect(Math.round(course.totalDistanceM)).toBe(row.distance);
  expect(elevationGainLoss(course.vertices.map(v => v.elevationM)).gain).toBe(row.gain);
  if (row.type === 'Climb') expect(course.elevationAt(course.totalDistanceM)).toBeGreaterThan(course.elevationAt(0));
});
