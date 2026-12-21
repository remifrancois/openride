import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRiderStore } from '@/rider/rider-store';
import { getRepository } from '@/models/repository';
import { listEfforts, saveSegment } from '@/segments/segment-store';
import { useRideStore } from './ride-store';
import { useGhostStore } from './ghost-store';

const state = useRideStore.getState;
const route = {
  id: 'testing', name: 'Test roll', location: 'Local', loop: false,
  points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.0001, lon: 0.0001 }],
};
const repo = getRepository(useRiderStore.getState().user.id);

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  state().init();
  state().setUseMock(true);
  await state().loadRoute(route);
  saveSegment({ id: 'test-sprint', name: 'Sprint', routeId: route.id, startM: 0, endM: 45, distanceM: 45 });
});

afterEach(async () => {
  state().reset();
  await state().disconnectTrainer();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ride lifecycle', () => {
  it('starts demo power on demand and saves the exact manual finish once', async () => {
    await state().start();
    vi.advanceTimersByTime(15800);
    const end = state().rideState;
    expect(end.distanceM).toBeGreaterThan(45);
    expect(end.autoPaused).toBe(false);
    const first = state().saveActivity();
    const again = state().saveActivity();
    state().reset(); // must not erase the in-flight recording
    expect(state().saving).toBe(true);
    const id = await first;
    expect(await again).toBe(id);
    expect(await state().saveActivity()).toBe(id);
    const activity = await repo.getActivity(id!);
    expect(activity?.samples.at(-1)?.km).toBeCloseTo(end.distanceM / 1000, 7);
    expect(activity?.summary.durationMs).toBe(end.elapsedMs);
    expect(activity?.completed).toBe(false);
    expect(activity?.simulated).toBe(true);
    expect(repo.listActivities()).toHaveLength(1);
    expect(listEfforts('test-sprint')).toHaveLength(1);
    await useGhostStore.getState().checkAvailability(route.id);
    expect(useGhostStore.getState().available).toBe(false);
  });

  it('records the final partial second on auto-finish and offers a complete replay', async () => {
    const length = state().totalDistanceM;
    saveSegment({ id: 'finish', name: 'Finish', routeId: route.id, startM: 0, endM: length, distanceM: length });
    await state().start();
    vi.advanceTimersByTime(10000);
    await state().saveActivity();
    state().reset();
    await state().start();
    vi.advanceTimersByTime(80000);
    expect(state().rideState.status).toBe('finished');
    const id = await state().saveActivity();
    const activity = await repo.getActivity(id!);
    expect(activity?.completed).toBe(true);
    expect(activity?.summary.durationMs).toBe(state().rideState.elapsedMs);
    expect(activity?.samples.at(-1)?.km).toBeCloseTo(length / 1000, 8);
    expect(listEfforts('finish')[0].timeMs).toBeCloseTo(state().rideState.elapsedMs, 3);
    await useGhostStore.getState().checkAvailability(route.id);
    expect(useGhostStore.getState().sourceActivityId).toBe(id);
  });

  it('keeps cumulative distance and times each pass of a loop', async () => {
    await state().loadRoute({ ...route, loop: true, points: [...route.points, route.points[0]] });
    await state().start();
    vi.advanceTimersByTime(85000);
    const end = state().rideState;
    expect(end.laps).toBeGreaterThanOrEqual(2);
    const total = end.laps * state().totalDistanceM + end.distanceM;
    const id = await state().saveActivity();
    const saved = await repo.getActivity(id!);
    expect(saved?.summary.distanceKm).toBeCloseTo(total / 1000, 3);
    expect(saved?.samples.every((s, i, all) => !i || s.km >= all[i - 1].km)).toBe(true);
    expect(listEfforts('test-sprint')).toHaveLength(end.laps + Number(end.distanceM >= 45));
    await repo.deleteActivity(id!);
    expect(listEfforts('test-sprint')).toHaveLength(0);
  });

  it('retains the snapshot after a failed save and retries with the same id', async () => {
    await state().start();
    vi.advanceTimersByTime(13000);
    vi.spyOn(repo, 'saveActivity').mockRejectedValueOnce(new Error('Quota exceeded'));
    expect(await state().saveActivity()).toBeNull();
    expect(state().saveError).toContain('Quota');
    const snapshot = state().lastActivity!;
    expect(snapshot.samples.length).toBeGreaterThan(10);
    await state().loadRoute({ ...route, id: 'different' });
    expect(state().routeId).toBe('testing');
    expect(await state().saveActivity()).toBe(snapshot.id);
    expect(state().saveError).toBeNull();
    expect(repo.listActivities()).toHaveLength(1);
  });
});

describe('planning and saved courses', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the previous course if directions are unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await state().planDestinationRide(route.points[0], route.points[1]);
    expect(state().routeId).toBe(route.id);
    expect(state().planError).toContain('cycling route');
    expect(state().planning).toBe(false);
  });

  it('saves the terrain locally and never sends GPX geometry to an elevation service', async () => {
    vi.stubGlobal('fetch', vi.fn());
    state().setUseElevationNetwork(true);
    const input = { ...route, source: 'gpx-import' as const, terrain: 'gpx' as const, elevations: [0, 10, 20] };
    await state().loadRoute(input);
    state().saveCourse();
    expect(state().library[0].elevations).toEqual(input.elevations);
    expect(state().elevationGainM).toBe(20);
    expect(fetch).not.toHaveBeenCalled();
    state().deleteCourse(route.id);
    expect(state().library).toHaveLength(0);
    state().setUseElevationNetwork(false);
  });
});
