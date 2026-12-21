/**
 * Screen Wake Lock helper — keeps the display on during a ride so the map, HUD
 * and BLE connection stay alive. Reacquires automatically when the tab becomes
 * visible again (the platform releases wake locks on visibility loss).
 *
 * No-ops gracefully where the API is unavailable (Firefox, older Safari).
 */

import { debug } from '@/debug/logger';

type WakeLockSentinelLike = { release(): Promise<void>; addEventListener?: unknown };

export function isWakeLockAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export class ScreenWakeLock {
  private sentinel: WakeLockSentinelLike | null = null;
  private wanted = false;
  private generation = 0;
  private visibilityHandler = () => {
    if (this.wanted && document.visibilityState === 'visible') void this.doAcquire();
  };

  /** Request the wake lock and keep it across tab switches until release(). */
  async acquire(): Promise<boolean> {
    this.wanted = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    return this.doAcquire();
  }

  async release(): Promise<void> {
    this.wanted = false;
    this.generation++;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    try {
      const sentinel = this.sentinel;
      this.sentinel = null;
      await sentinel?.release();
    } catch {
      /* already released */
    }
  }

  get active(): boolean {
    return this.sentinel !== null;
  }

  private async doAcquire(): Promise<boolean> {
    if (!isWakeLockAvailable()) return false;
    try {
      const nav = navigator as Navigator & {
        wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
      };
      const generation = ++this.generation;
      const next = await nav.wakeLock.request('screen');
      if (!this.wanted || generation !== this.generation) {
        await next.release();
        return false;
      }
      const previous = this.sentinel;
      this.sentinel = next;
      await previous?.release().catch(() => undefined);
      debug.info('system', 'Screen wake lock acquired');
      return true;
    } catch (e) {
      debug.warn('system', `Wake lock unavailable: ${e instanceof Error ? e.message : 'error'}`);
      this.sentinel = null;
      return false;
    }
  }
}
