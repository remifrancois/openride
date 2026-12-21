/**
 * Debug logger — a cross-cutting, zero-dependency verbose logger for diagnosing
 * device communication and the ride pipeline at home.
 *
 * It is OFF by default (near-zero overhead). Turn it ON from the in-app Debug
 * console, via `?debug=1`, or `localStorage['openride-debug']='1'`. When ON it
 * keeps a ring buffer of structured events (raw BLE frames, telemetry, SIM
 * commands, arbiter/engine/plugin events), notifies subscribers (the UI), and
 * mirrors to the browser console.
 *
 * This module imports nothing from the app so any layer (trainer, sensors,
 * store) can depend on it without creating cycles.
 */

export type DebugCategory =
  | 'system'
  | 'ble'
  | 'telemetry'
  | 'sim'
  | 'arbiter'
  | 'engine'
  | 'plugin'
  | 'geo'
  | 'store';

export type DebugLevel = 'debug' | 'info' | 'warn' | 'error';
export type Direction = 'tx' | 'rx';

export interface DebugEvent {
  id: number;
  t: number; // epoch ms
  category: DebugCategory;
  level: DebugLevel;
  message: string;
  dir?: Direction;
  data?: unknown;
}

const LEVEL_ORDER: Record<DebugLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const STORAGE_KEY = 'openride-debug';
const MAX_EVENTS = 2000;

export function toHex(bytes: ArrayLike<number>): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}

function initialEnabled(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('debug') === '1') return true;
      if (window.localStorage?.getItem(STORAGE_KEY) === '1') return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

class DebugLogger {
  private _enabled = initialEnabled();
  private _minLevel: DebugLevel = 'debug';
  private buffer: DebugEvent[] = [];
  private subscribers = new Set<(events: DebugEvent[]) => void>();
  private seq = 0;
  /** Mirror events to the browser console when enabled. */
  mirrorConsole = true;

  get enabled(): boolean {
    return this._enabled;
  }

  setEnabled(on: boolean): void {
    this._enabled = on;
    try {
      if (typeof window !== 'undefined') {
        if (on) window.localStorage?.setItem(STORAGE_KEY, '1');
        else window.localStorage?.removeItem(STORAGE_KEY);
      }
    } catch {
      /* ignore */
    }
    this.log('system', 'info', `Debug mode ${on ? 'ENABLED' : 'disabled'}`);
    this.notify();
  }

  get minLevel(): DebugLevel {
    return this._minLevel;
  }

  setMinLevel(level: DebugLevel): void {
    this._minLevel = level;
  }

  log(category: DebugCategory, level: DebugLevel, message: string, data?: unknown, dir?: Direction): void {
    if (!this._enabled) return;
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this._minLevel]) return;

    const evt: DebugEvent = { id: ++this.seq, t: Date.now(), category, level, message, data, dir };
    this.buffer.push(evt);
    if (this.buffer.length > MAX_EVENTS) this.buffer.splice(0, this.buffer.length - MAX_EVENTS);

    if (this.mirrorConsole && typeof console !== 'undefined') {
      const tag = `%c[OR:${category}${dir ? ':' + dir : ''}]`;
      const style =
        level === 'error'
          ? 'color:#e6a3ac'
          : level === 'warn'
            ? 'color:#e0b980'
            : dir === 'tx'
              ? 'color:#8fd4a3'
              : dir === 'rx'
                ? 'color:#8fc7e0'
                : 'color:#9db4bd';
      const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      if (data !== undefined) fn(tag, style, message, data);
      else fn(tag, style, message);
    }

    this.notify();
  }

  // Convenience helpers -------------------------------------------------------
  debug(category: DebugCategory, message: string, data?: unknown): void {
    this.log(category, 'debug', message, data);
  }
  info(category: DebugCategory, message: string, data?: unknown): void {
    this.log(category, 'info', message, data);
  }
  warn(category: DebugCategory, message: string, data?: unknown): void {
    this.log(category, 'warn', message, data);
  }
  error(category: DebugCategory, message: string, data?: unknown): void {
    this.log(category, 'error', message, data);
  }
  /** BLE frame logging (raw bytes rendered as hex + optional decoded payload). */
  ble(dir: Direction, message: string, bytes?: ArrayLike<number>, decoded?: unknown): void {
    if (!this._enabled) return;
    const data =
      bytes !== undefined ? { hex: toHex(bytes), ...(decoded !== undefined ? { decoded } : {}) } : decoded;
    this.log('ble', 'debug', message, data, dir);
  }

  subscribe(cb: (events: DebugEvent[]) => void): () => void {
    this.subscribers.add(cb);
    cb(this.buffer);
    return () => this.subscribers.delete(cb);
  }

  snapshot(): DebugEvent[] {
    return this.buffer.slice();
  }

  clear(): void {
    this.buffer = [];
    this.notify();
  }

  /** Plain-text export for pasting into a bug report. */
  export(): string {
    return this.buffer
      .map((e) => {
        const ts = new Date(e.t).toISOString().slice(11, 23);
        const d = e.data !== undefined ? ' ' + safeStringify(e.data) : '';
        return `[${ts}] ${e.level.toUpperCase().padEnd(5)} ${e.category}${e.dir ? '/' + e.dir : ''}: ${e.message}${d}`;
      })
      .join('\n');
  }

  private notify(): void {
    const snap = this.buffer;
    this.subscribers.forEach((cb) => cb(snap));
  }
}

function safeStringify(v: unknown): string {
  try {
    return typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** Global singleton. */
export const debug = new DebugLogger();
