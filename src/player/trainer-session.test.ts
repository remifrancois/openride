import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockTrainerDevice } from '@/trainer/mock-device';
import { pluginRegistry } from '@/trainer/plugins';
import { useWorkoutStore } from '@/workouts/workout-store';
import { useRideStore } from './ride-store';

const state = useRideStore.getState;
const workout = useWorkoutStore.getState;
const hill = {
  id: 'test-hill', name: 'Test hill', location: 'Local', loop: false,
  points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.02 }], elevations: [0, 267],
};

async function pair(maxGradePercent = 20) {
  const device = new MockTrainerDevice({ power: 220, capabilities: { maxGradePercent } });
  pluginRegistry.register({
    id: 'test', name: 'Test bench', description: 'Simulated trainer', protocol: 'mock',
    kind: 'trainer', isAvailable: () => true, unavailableReason: () => undefined,
    connect: async () => { await device.connect(); return { type: 'trainer', device }; },
  });
  await state().connectPlugin('test');
  return device;
}

beforeEach(async () => {
  vi.useFakeTimers();
  state().init();
  state().setFtp(250);
  state().setUseMock(true);
  await state().loadRoute(hill);
});

afterEach(async () => {
  state().reset();
  workout().clear();
  await state().disconnectTrainer();
  pluginRegistry.unregister('test');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ride and trainer coordination', () => {
  it('uses the same physics regardless of trainer grade limit or difficulty', async () => {
    const run = async (limit: number, difficulty = 100) => {
      const device = await pair(limit);
      state().setRider({ trainerDifficultyPercent: difficulty });
      await state().loadRoute(hill);
      await state().start();
      vi.advanceTimersByTime(120000);
      const measured = state().rideState;
      expect(measured.gradePercent).toBeCloseTo(12, 0);
      expect(device.lastSimulation!.gradePercent).toBeCloseTo(Math.min(limit, 12 * difficulty / 100), 1);
      state().reset();
      await state().disconnectTrainer();
      return measured.distanceM;
    };
    const full = await run(20);
    expect(await run(5)).toBeCloseTo(full, 6);
    expect(await run(20, 50)).toBeCloseTo(full, 6);
  });

  it('keeps ERG exclusive, releases on pause and reissues the same target after resume', async () => {
    const device = await pair();
    const targets = vi.spyOn(device, 'setTargetPower');
    workout().selectBuiltin('builtin-base-20');
    state().setVirtualShifting(true);
    await state().start();
    await vi.advanceTimersByTimeAsync(1700);
    expect(state().virtualShifting).toBe(false);
    expect(targets).toHaveBeenCalledWith(113);
    expect(device.simulationHistory).toHaveLength(0);
    state().pause();
    expect(device.lastTargetPower).toBeNull();
    const t = state().rideState.movingTimeMs;
    await vi.advanceTimersByTimeAsync(10000);
    expect(state().rideState.movingTimeMs).toBe(t);
    state().resume();
    await vi.advanceTimersByTimeAsync(100);
    expect(device.lastTargetPower).toBe(113);
    expect(targets).toHaveBeenCalledTimes(2);
    state().reset();
    expect(device.lastTargetPower).toBeNull();
  });

  it('adjusts real ERG commands during intervals and resumes at the new bias without changing FTP', async () => {
    const device = await pair();
    workout().selectBuiltin('builtin-base-20');
    await state().start();
    await vi.advanceTimersByTimeAsync(2000);
    workout().setIntensity(120);
    await vi.advanceTimersByTimeAsync(1500);
    expect(device.lastTargetPower).toBe(135);
    state().pause();
    workout().setIntensity(80);
    await vi.advanceTimersByTimeAsync(1500);
    expect(device.lastTargetPower).toBeNull();
    state().resume();
    await vi.advanceTimersByTimeAsync(1500);
    expect(device.lastTargetPower).toBe(90);
    expect(state().ftpWatts).toBe(250);
    state().reset();
    expect(workout().intensity).toBe(100);
  });

  it('turns back at the finish of a short course and switches to SIM only on free intervals', async () => {
    const device = await pair();
    await state().loadRoute({ ...hill, points: [hill.points[0], { lat: 0, lon: 0.0004 }], elevations: [10, 10] });
    const length = state().totalDistanceM;
    const xml = '<workout_file><name>Test session</name><workout><SteadyState Duration="12" Power="0.8"/>' +
      '<FreeRide Duration="10"/><SteadyState Duration="5" Power="0.7"/></workout></workout_file>';
    expect(workout().importZwo(xml)).toBe(true);
    expect(state().totalDistanceM).toBeCloseTo(length * 2, 4);
    await state().start();
    await vi.advanceTimersByTimeAsync(13500);
    expect(state().rideState.status).toBe('riding');
    expect(state().externalErgActive).toBe(false);
    expect(device.lastSimulation).not.toBeNull();
    expect(device.lastTargetPower).toBeNull();
    await vi.advanceTimersByTimeAsync(10000);
    expect(device.lastTargetPower).toBe(175);
    await vi.advanceTimersByTimeAsync(6000);
    expect(workout().completed).toBe(true);
    expect(device.lastTargetPower).toBeNull();
    expect(state().lastActivity?.mode).toBe('workout');
    expect(state().lastActivity?.workoutName).toBe('Test session');
    expect(state().lastSavedActivityId).toBeTruthy();
    state().reset();
    expect(state().totalDistanceM).toBeCloseTo(length, 4);
  });

  it('never silently substitutes demo power for an unavailable Bluetooth trainer', async () => {
    state().setUseMock(false);
    await state().connectTrainer();
    await state().start();
    expect(state().connection).not.toBe('connected');
    expect(state().rideState.status).toBe('idle');
    expect(state().deviceMessage).toContain('Bluetooth');
  });

  it('pauses and releases load on power loss or a rejected command', async () => {
    const device = await pair();
    await state().start();
    await vi.advanceTimersByTimeAsync(2200);
    device.stopAuto();
    await vi.advanceTimersByTimeAsync(3300);
    expect(state().rideState.status).toBe('paused');
    expect(state().deviceMessage).toContain('Power signal');
    expect(device.lastSimulation?.gradePercent).toBe(0);
    vi.spyOn(device, 'setSimulation').mockRejectedValueOnce(new Error('Control refused'));
    state().resume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state().rideState.status).toBe('paused');
    expect(state().deviceMessage).toContain('Control refused');
  });

  it('releases manual ERG on finish and allows telemetry-only operation', async () => {
    const device = await pair();
    state().setTargetPower(200);
    await state().start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(device.lastTargetPower).toBe(200);
    await state().saveActivity();
    expect(device.lastTargetPower).toBeNull();
    expect(state().lastSavedActivityId).toBeTruthy();
  });
});
