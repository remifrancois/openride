import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { readJSON, writeJSON } from '@/lib/storage';
import { useRideStore } from '@/player/ride-store';
import { useWorkoutStore } from './workout-store';

export interface Alerts { sound: boolean; countdown: boolean; limit: number | null }
const key = (id: string) => 'openride-alerts-' + id;
const defaults: Alerts = { sound: false, countdown: true, limit: null };
export const useAlerts = create<Alerts & {
  load: (rider: string) => void;
  update: (rider: string, patch: Partial<Alerts>) => void;
}>((set, get) => ({
  ...defaults,
  load(id) {
    const saved = readJSON<Alerts>(key(id), defaults);
    const limit = saved?.limit;
    set({ sound: saved?.sound === true, countdown: saved?.countdown !== false,
      limit: limit && Number.isInteger(limit) && limit >= 60 && limit <= 240 ? limit : null });
  },
  update(id, patch) {
    set(patch);
    const { sound, countdown, limit } = get();
    writeJSON(key(id), { sound, countdown, limit });
  },
}));

let audio: AudioContext | undefined;

// Called from a user gesture so browsers allow playback.
export function activateSounds() {
  if (!useAlerts.getState().sound || typeof AudioContext === 'undefined') return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  } catch { /* Visual cues remain available. */ }
}

function tone(hz: number, seconds: number) {
  if (audio?.state !== 'running') return;
  const gain = audio.createGain(), oscillator = audio.createOscillator(), at = audio.currentTime;
  oscillator.frequency.value = hz;
  gain.gain.setValueAtTime(0.001, at);
  gain.gain.exponentialRampToValueAtTime(.09, at + .015);
  gain.gain.exponentialRampToValueAtTime(.001, at + seconds);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at + seconds);
}

export function useRideAlerts() {
  const { sound, countdown, limit } = useAlerts();
  const running = useRideStore(s => s.rideState.status === 'riding' && !s.rideState.autoPaused);
  const bpm = useRideStore(s => s.rideState.heartRateBpm);
  const elapsed = useRideStore(s => Math.floor(s.rideState.elapsedMs / 1000));
  const { armed, currentIndex, stepRemainingSec } = useWorkoutStore();
  const alarm = running && limit != null && bpm != null && bpm > limit;
  const remaining = running && countdown && armed && stepRemainingSec >= 1 && stepRemainingSec <= 3 ? stepRemainingSec : 0;
  const last = useRef(-10);
  useEffect(() => {
    if (!alarm) { last.current = -10; return; }
    if (sound && elapsed - last.current >= 10) { last.current = elapsed; tone(440, .65); }
  }, [sound, alarm, elapsed]);
  useEffect(() => {
    if (sound && remaining && !alarm) tone(remaining === 1 ? 1050 : 780, .2);
  }, [sound, remaining, currentIndex, alarm]);
  return { alarm, remaining, limit };
}
