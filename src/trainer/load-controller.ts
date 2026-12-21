import type { RideState, RiderProfile } from '@/ride-engine/types';
import { virtualShiftTarget } from '@/ride-engine/virtual-shifting';
import { fitRange } from './ftms-codec';
import type { TrainerDevice, SimulationParams } from './types';

export type LoadMode = 'road' | 'virtual' | 'power' | 'resistance';
export type LoadTarget =
  | { kind: 'sim'; value: number; params: SimulationParams }
  | { kind: 'erg' | 'resistance'; value: number };

export interface LoadSettings {
  mode: LoadMode;
  virtualGear: number;
  manualPowerW: number;
  manualResistance: number;
  workoutName: string | null;
  workoutTargetW: number | null;
  rider: RiderProfile;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Exactly one owner per tick. The engine's simulation events describe terrain.
 * All hardware writes, including transitions out of ERG, pass through here.
 */
export class LoadController {
  private previous: LoadTarget | null = null;
  private sentAt = 0;
  private generation = 0;
  private releasePending: Promise<void> | null = null;

  constructor(
    private readonly device: TrainerDevice,
    private readonly report: (target: LoadTarget | null) => void,
    private readonly error: (error: Error) => void,
  ) {}

  update(state: RideState, settings: LoadSettings, sim: SimulationParams | null, now: number) {
    if (this.releasePending) return;
    if (this.device.status !== 'connected' || state.status !== 'riding' || state.autoPaused) {
      void this.release();
      return;
    }
    const caps = this.device.capabilities;
    if (!caps.controllable) return;
    const mode: LoadMode = settings.workoutName
      ? settings.workoutTargetW == null ? 'road' : 'power'
      : settings.mode;
    const last = this.previous;
    const since = now - this.sentAt;
    let target: LoadTarget | null = null;
    if (mode === 'road' && caps.simulation && sim) {
      const requested = clamp(sim.gradePercent, -caps.maxGradePercent, caps.maxGradePercent);
      const old = last?.kind === 'sim' ? last.value : 0;
      // Bound the change felt by the rider on abrupt GPX transitions. The
      // physical road grade is still used at full strength for avatar speed.
      const change = last?.kind === 'sim' ? clamp(since / 1000, 0, 1) * 3 : 2;
      const grade = Math.round(clamp(requested, old - change, old + change) * 100) / 100;
      target = { kind: 'sim', value: grade, params: { ...sim, gradePercent: grade } };
    } else if (mode === 'resistance' && caps.resistance) {
      const range = caps.resistanceRange ?? { min: 0, max: 100, increment: 1 };
      target = { kind: 'resistance', value: fitRange(settings.manualResistance, range) };
    } else if ((mode === 'power' || mode === 'virtual') && caps.erg) {
      const range = caps.powerRange ?? { min: 0, max: 1500, increment: 1 };
      const watts = mode === 'virtual'
        ? virtualShiftTarget(state.cadenceRpm, settings.virtualGear, state.gradePercent, settings.rider, range.max).targetPowerW
        : settings.workoutTargetW ?? settings.manualPowerW;
      // A stalled crank must not be held against an ERG target.
      if (watts > 0 && state.cadenceRpm !== 0 && (mode !== 'virtual' || state.cadenceRpm != null)) {
        const value = fitRange(clamp(watts, 0, 1500), range);
        target = { kind: 'erg', value };
      }
    }
    if (!target || !Number.isFinite(target.value)) {
      void this.release();
      return;
    }
    if (last?.kind === target.kind && since >= 0) {
      const threshold = target.kind === 'sim' ? 0.3 : target.kind === 'erg' ? 3 : 0.05;
      const heartbeat = target.kind === 'sim' ? 1000 : 2000;
      if (since < 250 || (Math.abs(last.value - target.value) < threshold && since < heartbeat)) return;
    }
    this.previous = target;
    this.sentAt = now;
    const generation = this.generation;
    const result = target.kind === 'sim' ? this.device.setSimulation(target.params)
      : target.kind === 'erg' ? this.device.setTargetPower(target.value)
        : this.device.setResistanceLevel(target.value);
    void result.then(() => {
      if (this.generation === generation && this.previous === target) this.report(target);
    }).catch(error => {
      if (this.generation === generation) this.error(error);
    });
  }

  release(): Promise<void> {
    if (this.releasePending) return this.releasePending;
    this.generation++;
    const last = this.previous;
    this.previous = null;
    this.sentAt = 0;
    if (!last) return Promise.resolve();
    this.report(null);
    const device = this.device;
    if (device.status !== 'connected') return Promise.resolve();
    const neutral = device.release ? device.release()
      : last.kind === 'sim' ? device.setSimulation({ ...last.params, gradePercent: 0 })
        : last.kind === 'resistance' ? device.setResistanceLevel(0) : device.setTargetPower(0);
    this.releasePending = neutral.catch(() => {
      this.error(new Error('Trainer stop was not confirmed. Check resistance on the trainer.'));
    }).finally(() => { this.releasePending = null; });
    return this.releasePending;
  }
}
