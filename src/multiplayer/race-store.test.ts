import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { useRideStore } from '@/player/ride-store';
import { useRaceStore } from './race-store';
import { LocalRaceTransport } from './local-transport';
import { computeStandings } from './race-utils';
import type { PeerState } from './types';

const state = useRideStore.getState;
const race = useRaceStore.getState;
const course = {
  id: 'closed', name: 'Test circuit', location: 'Local', loop: true,
  points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.001, lon: 0 }, { lat: 0, lon: 0 }],
};

beforeEach(async () => {
  vi.useFakeTimers();
  state().init();
  state().setUseMock(true);
  state().setDemoPower(80);
  await state().loadRoute(course);
  race().setFieldSize(2);
  await race().joinRace();
});

afterEach(async () => {
  race().leaveRace();
  state().reset();
  await state().disconnectTrainer();
  vi.useRealTimers();
});

describe('local racing', () => {
  it('starts on the ride clock, pauses and ranks the actual finish order on a loop', async () => {
    vi.advanceTimersByTime(600000);
    expect(race().peers.map(p => p.distanceM)).toEqual([0, 0]);
    await state().start();
    vi.advanceTimersByTime(10000);
    state().pause();
    const distances = race().peers.map(p => p.distanceM);
    expect(distances[0]).toBeGreaterThan(0);
    vi.advanceTimersByTime(60000);
    expect(race().peers.map(p => p.distanceM)).toEqual(distances);
    state().resume();
    vi.advanceTimersByTime(100000);
    await state().saveActivity();
    expect(state().rideState.status).toBe('finished');
    expect(state().lastActivity?.laps).toBe(1);
    expect(state().lastActivity?.raceResult).toEqual({ place: 3, batchSize: 3, kind: 'local' });
    expect(race().peers.every(p => p.finished && p.isBot)).toBe(true);
    expect(race().myPlace).toBe(3);
    state().reset();
    expect(race().inRace).toBe(false);
  });

  it('leaves old fields on course change or cancelled joins', async () => {
    await state().loadRoute({ ...course, id: 'new' });
    expect(race().inRace).toBe(false);
    const pending = race().joinRace();
    race().leaveRace();
    await pending;
    expect(race().joining).toBe(false);
    expect(race().peers).toHaveLength(0);
  });

  it('uses the route slope for pacers and compares finish times on a tie in distance', async () => {
    const run = async (gradePercent: number) => {
      const field = new LocalRaceTransport(() => ({ gradePercent, elevationM: 0 }));
      await field.join({ roomId: 'test', routeDistanceM: 5000, capacityPerBatch: 10, fieldSize: 1 });
      let peers: PeerState[] = [];
      field.onPeers(p => { peers = p; });
      for (let i = 1; i <= 100; i++) field.sendState({
        id: 'self', name: 'Rider', distanceM: 0, speedKmh: 0, powerW: 200, finished: false, elapsedMs: i * 500,
      });
      return peers[0];
    };
    const hill = await run(9);
    const flat = await run(0);
    expect(hill.distanceM).toBeLessThan(flat.distanceM * 0.6);
    const rows = computeStandings({ ...hill, id: 'me', finishMs: 20000, finished: true }, [
      { ...hill, finishMs: 15000, finished: true },
    ]);
    expect(rows[1].isSelf).toBe(true);
  });
});
