import { afterEach, expect, it, vi } from 'vitest';
import { importGpx } from '@/routing/gpx';
import { asCourse, emptyPlan, insertAt, MAX_STOPS, planRoad, problem, stopsFor, toGpx } from './routing';

const a = { lat: 48.86, lon: 2.34 };
const b = { lat: 48.86, lon: 2.35 };
const c = { lat: 48.87, lon: 2.35 };
const triangle = { ...emptyPlan(), stops: [a, b, c], loop: true };
afterEach(() => vi.unstubAllGlobals());

it('projects onto a leg on either side of a bend and handles the closing leg', () => {
  expect(insertAt(triangle, undefined, { ...b, lon: 2.3499 })).toBe(1);
  expect(insertAt(triangle, undefined, { ...b, lat: 48.8601 })).toBe(2);
  expect(insertAt(triangle, undefined, { lat: 48.865, lon: 2.345 })).toBe(3);
  expect(stopsFor(triangle)).toEqual([a, b, c, a]);
  expect(triangle.stops).toHaveLength(3);
});

it('rejects invalid coordinates, duplicates, oversize plans and conflicting exclusions before routing', () => {
  expect(problem({ ...triangle, stops: [a, a] })).toMatch(/10 m/);
  expect(problem({ ...triangle, stops: [a, { ...b, lat: NaN }] })).toMatch(/Invalid/);
  expect(problem({ ...triangle, stops: Array(MAX_STOPS + 1).fill(a) })).toMatch(/Too many/);
  expect(problem({ ...triangle, avoid: [{ ...a, radius: 100 }] })).toMatch(/outside/);
  expect(problem({ ...triangle, stops: [a, { ...b, lat: 53.9 }] })).toMatch(/500 km/);
});

it('keeps straight-line planning local, preserves only the pins for editing and exports a readable GPX', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const plan = { ...triangle, profile: 'direct' as const };
  const path = await planRoad(plan, 0, new AbortController().signal);
  expect(path.points.length).toBeGreaterThan(4);
  expect(path.points[0]).toEqual(path.points.at(-1));
  expect(path.elevations).toBeUndefined();
  expect(asCourse(path, plan, ' Loop ').itinerary?.stops).toEqual([a, b, c]);
  const xml = toGpx(path, 'Canal <A> & River');
  const course = await importGpx({ name: 'loop.gpx', size: xml.length, text: async () => xml } as File);
  expect(course.name).toBe('Canal <A> & River');
  expect(course.id).toBe(path.id);
  expect(request).not.toHaveBeenCalled();
});

it('refuses a road response that jumps to a different region', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ features: [{ geometry: { type: 'LineString', coordinates: [[2.34, 48.86], [3, 49]] } }] }),
  }));
  await expect(planRoad(triangle, 0, new AbortController().signal)).rejects.toThrow('No cycling route');
});
