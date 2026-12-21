/**
 * Safe browser-storage helpers shared by every persistence layer (repository,
 * segment store, badge engine, dev auth provider).
 *
 * All functions are exception-safe: storage being unavailable (SSR, private
 * mode, quota) or corrupt JSON never throws — callers get their fallback and
 * the app keeps working. This is the single place that touches
 * `window.localStorage` directly.
 */

export function hasStorage(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.localStorage;
  } catch {
    return false;
  }
}

/** Read and parse a JSON value, returning `fallback` on absence or corruption. */
export function readJSON<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Serialize and write a JSON value. Quota or serialization errors are
 * swallowed; use {@link writeJSONChecked} when the caller must know.
 */
export function writeJSON(key: string, value: unknown): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / serialization errors are non-fatal */
  }
}

/** Like {@link writeJSON} but returns whether the write succeeded. */
export function writeJSONChecked(key: string, value: unknown): boolean {
  if (!hasStorage()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readString(key: string): string | null {
  if (!hasStorage()) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeString(key: string, value: string | null): void {
  if (!hasStorage()) return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function removeItem(key: string): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** All storage keys starting with `prefix` (used for namespaced scans). */
export function listKeys(prefix: string): string[] {
  if (!hasStorage()) return [];
  const out: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) out.push(k);
    }
  } catch {
    /* ignore */
  }
  return out;
}
