/**
 * Workout store — executes a structured workout during a ride.
 *
 * The workout clock is the ride's *moving time*, so auto-pause (standstill)
 * freezes the interval clock exactly like Zwift. Targets go to the trainer in
 * ERG via the ride store; SIM commands are suppressed while a workout owns
 * the trainer (ride-store.externalErgActive).
 */

import { create } from 'zustand';
import { useRideStore } from '@/player/ride-store';
import { stepAt, targetWattsAt, workoutTotalSec, BUILTIN_WORKOUTS, type Workout } from './model';
import { isAssessment } from './collection';
import { parseZwo } from './zwo';
import { debug } from '@/debug/logger';

export interface WorkoutStore {
  workout: Workout | null;
  /** Selected + will run with the next/current ride. */
  armed: boolean;
  /** Live execution state (while riding). */
  currentIndex: number;
  stepLabel: string | null;
  stepRemainingSec: number;
  targetW: number | null;
  intensity: number;
  setIntensity: (percent: number) => void;
  totalSec: number;
  completed: boolean;
  importError: string | null;

  selectBuiltin: (id: string) => void;
  select: (workout: Workout | null) => void;
  importZwo: (xmlText: string, fileName?: string) => boolean;
  clear: () => void;
}

export const useWorkoutStore = create<WorkoutStore>((set, get) => ({
  workout: null,
  armed: false,
  currentIndex: -1,
  stepLabel: null,
  stepRemainingSec: 0,
  targetW: null,
  intensity: 100,
  setIntensity(percent) {
    const { workout, armed } = get();
    const rs = useRideStore.getState();
    const st = rs.rideState;
    if (!workout || !armed || !Number.isFinite(percent) || isAssessment(workout.id) ||
        (st.status !== 'riding' && st.status !== 'paused')) return;
    const intensity = Math.min(125, Math.max(50, Math.round(percent)));
    const targetW = targetWattsAt(workout, st.movingTimeMs / 1000, rs.ftpWatts, intensity);
    set({ intensity, targetW });
    // The load controller owns hardware writes and releases on pause.
    rs.setWorkout(workout.name, targetW);
  },
  totalSec: 0,
  completed: false,
  importError: null,

  selectBuiltin(id) {
    if (useRideStore.getState().rideState.status !== 'idle') return;
    get().select(BUILTIN_WORKOUTS.find((w) => w.id === id) ?? null);
  },

  select(workout) {
    if (useRideStore.getState().rideState.status !== 'idle') return;
    set({
      workout,
      armed: !!workout,
      intensity: 100,
      completed: false,
      importError: null,
      totalSec: workout ? workoutTotalSec(workout) : 0,
      currentIndex: -1,
      targetW: null,
      stepLabel: null,
    });
    useRideStore.getState().setWorkout(workout?.name ?? null, null);
  },

  importZwo(xmlText, fileName) {
    if (useRideStore.getState().rideState.status !== 'idle') return false;
    try {
      const workout = parseZwo(xmlText, fileName?.replace(/\.zwo$/i, ''));

      get().select(workout);
      debug.info('store', `Workout imported: ${workout.name} (${workout.steps.length} steps)`);
      return true;
    } catch (e) {
      set({ importError: e instanceof Error ? e.message : 'Could not read workout file' });
      return false;
    }
  },

  clear() {
    set({ workout: null, armed: false, intensity: 100, completed: false, currentIndex: -1, targetW: null, stepLabel: null, totalSec: 0, stepRemainingSec: 0, importError: null });
    useRideStore.getState().setWorkout(null, null);
  },
}));

// Scheduler: drive ERG targets from the ride's moving time.
useRideStore.subscribe((rs, previous) => {
  const ws = useWorkoutStore.getState();
  const st = rs.rideState;
  if (st === previous.rideState) return;
  if (st.status === 'idle' && previous.rideState.status !== 'idle' && ws.workout) {
    ws.clear();
    return;
  }
  if (!ws.armed || !ws.workout || st.status !== 'riding' || st.autoPaused) return;
  const tSec = st.movingTimeMs / 1000;
  const resolved = stepAt(ws.workout, tSec);
  if (!resolved) {
    useWorkoutStore.setState({ completed: true, armed: false, targetW: null, stepLabel: 'Done', stepRemainingSec: 0 });
    void rs.saveActivity();
    return;
  }
  const targetW = targetWattsAt(ws.workout, tSec, rs.ftpWatts, ws.intensity);
  const remaining = Math.ceil(resolved.stepRemainingSec);
  if (resolved.index !== ws.currentIndex || remaining !== ws.stepRemainingSec || targetW !== ws.targetW) {
    useWorkoutStore.setState({
      currentIndex: resolved.index,
      stepLabel: resolved.step.label ?? 'Step ' + (resolved.index + 1),
      stepRemainingSec: remaining, targetW,
    });
  }
  rs.setWorkout(ws.workout.name, targetW);
});
