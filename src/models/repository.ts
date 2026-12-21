/**
 * Repository — persistence layer for activities, routes and profile.
 *
 * The interface is storage-agnostic so it can later be backed by the OpenRide
 * cloud API (JWT-authenticated). The default implementation uses localStorage,
 * namespaced per user id, and keeps a lightweight activity index separate from
 * the (potentially large) sample arrays.
 *
 * Scale notes (mirrors docs/engineering/database.md):
 * - Activity IDs are UUID-based (`generateId`), matching the cloud schema.
 * - The index carries every aggregate the UI and the badge engine need, so
 *   listing/statistics never deserialize per-second sample arrays.
 * - `SCHEMA_VERSION` is persisted per user so future layouts can migrate
 *   forward deterministically.
 */

import type {
  Activity,
  ActivityIndexEntry,
  StoredRoute,
  UserProfile,
} from './types';
import { readJSON, writeJSON, writeJSONChecked, removeItem, readString, writeString } from '@/lib/storage';
import { deleteEffortsForActivity } from '@/segments/segment-store';
import { idbAvailable, idbGet, idbPut, idbDelete } from '@/lib/idb';

export interface Repository {
  listActivities(): ActivityIndexEntry[];
  /** Async: sample blobs live in IndexedDB (localStorage fallback + migration). */
  getActivity(id: string): Promise<Activity | null>;
  saveActivity(activity: Activity): Promise<void>;
  deleteActivity(id: string): Promise<void>;
  /**
   * Synchronous legacy read — only finds blobs still in localStorage (pre-v3
   * data that has not been migrated yet). Used by the badge engine's
   * legacy-index backfill; new code must use getActivity().
   */
  getActivityLegacySync(id: string): Activity | null;

  listRoutes(): StoredRoute[];
  getRoute(id: string): StoredRoute | null;
  saveRoute(route: StoredRoute): void;
  deleteRoute(id: string): void;

  getProfile(): UserProfile | null;
  saveProfile(profile: UserProfile): void;
}

const NS = 'openride-core';
/**
 * Bump when the persisted layout changes; migrations key off the stored value.
 * v3: activity sample blobs moved from localStorage to IndexedDB (migrated
 * lazily on read/write — the index format is unchanged).
 */
export const SCHEMA_VERSION = 3;

function key(userId: string, kind: string, id?: string): string {
  return id ? `${NS}:${userId}:${kind}:${id}` : `${NS}:${userId}:${kind}`;
}

/** Build the denormalized index entry for an activity (no samples). */
export function toIndexEntry(activity: Activity): ActivityIndexEntry {
  return {
    id: activity.id,
    title: activity.title,
    mode: activity.mode,
    startedAt: activity.startedAt,
    distanceKm: activity.summary.distanceKm,
    durationMs: activity.summary.durationMs,
    elevationGainM: activity.summary.elevationGainM,
    avgPowerW: activity.summary.avgPowerW,
    maxPowerW: activity.summary.maxPowerW,
    energyKJ: activity.summary.energyKJ,
    avgWattsPerKg: activity.summary.avgWattsPerKg,
    location: activity.location,
    routeId: activity.routeId,
    routeDistanceM: activity.routeDistanceM,
    completed: activity.completed,
    simulated: activity.simulated,
    firstLapMs: activity.firstLapMs,
    laps: activity.laps,
    terrain: activity.terrain,
    workoutName: activity.workoutName,
    raceResult: activity.raceResult,
  };
}

export class LocalStorageRepository implements Repository {
  constructor(private readonly userId: string) {
    this.ensureSchemaVersion();
  }

  private ensureSchemaVersion(): void {
    const k = key(this.userId, 'schema-version');
    const current = Number(readString(k) ?? '0');
    if (current < SCHEMA_VERSION) {
      // v1 → v2: index entries gained maxPowerW/energyKJ/avgWattsPerKg (lazy).
      // v2 → v3: sample blobs move to IndexedDB — migrated lazily per blob on
      // read/write, so the version stamp only records the target layout.
      writeString(k, String(SCHEMA_VERSION));
    }
  }

  private indexKey() {
    return key(this.userId, 'activities-index');
  }

  private blobKey(id: string): string {
    return key(this.userId, 'activity', id);
  }

  listActivities(): ActivityIndexEntry[] {
    return readJSON<ActivityIndexEntry[]>(this.indexKey(), []).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    );
  }

  getActivityLegacySync(id: string): Activity | null {
    return readJSON<Activity | null>(this.blobKey(id), null);
  }

  async getActivity(id: string): Promise<Activity | null> {
    if (idbAvailable()) {
      try {
        const fromIdb = await idbGet<Activity>(this.blobKey(id));
        if (fromIdb) return fromIdb;
        // Lazy migration: pre-v3 blob still in localStorage → move it over.
        const legacy = this.getActivityLegacySync(id);
        if (legacy) {
          await idbPut(this.blobKey(id), legacy);
          removeItem(this.blobKey(id));
          return legacy;
        }
        return null;
      } catch {
        // IDB failure (private mode quirks) — fall back to localStorage.
        return this.getActivityLegacySync(id);
      }
    }
    return this.getActivityLegacySync(id);
  }

  async saveActivity(activity: Activity): Promise<void> {
    const blobKey = this.blobKey(activity.id);
    let persisted = false;
    if (idbAvailable()) {
      try {
        await idbPut(blobKey, activity);
        persisted = true;
        removeItem(blobKey);
      } catch {
        // Private browsing can expose IndexedDB without permitting a write.
      }
    }
    if (!persisted && !writeJSONChecked(blobKey, activity)) {
      throw new Error('Storage is full or unavailable. Export the ride or free space and retry.');
    }
    // A failed index write must never appear to the rider as a successful save.
    this.indexActivity(activity);
  }

  private indexActivity(activity: Activity): void {
    const index = readJSON<ActivityIndexEntry[]>(this.indexKey(), []).filter(
      (e) => e.id !== activity.id,
    );
    index.push(toIndexEntry(activity));
    if (!writeJSONChecked(this.indexKey(), index)) {
      throw new Error('Could not update ride history. Export the ride or free space and retry.');
    }
  }

  async deleteActivity(id: string): Promise<void> {
    const blobKey = this.blobKey(id);
    if (idbAvailable()) {
      try {
        await idbDelete(blobKey);
      } catch {
        if (!this.getActivityLegacySync(id)) throw new Error('Could not delete the ride. Try again.');
      }
    }
    removeItem(blobKey);
    const index = this.listActivities().filter((e) => e.id !== id);
    if (!writeJSONChecked(this.indexKey(), index)) throw new Error('Could not update ride history.');
    deleteEffortsForActivity(this.userId, id);
  }

  listRoutes(): StoredRoute[] {
    return readJSON<StoredRoute[]>(key(this.userId, 'routes'), []);
  }

  getRoute(id: string): StoredRoute | null {
    return this.listRoutes().find((r) => r.id === id) ?? null;
  }

  saveRoute(route: StoredRoute): void {
    const routes = this.listRoutes().filter((r) => r.id !== route.id);
    routes.push(route);
    if (!writeJSONChecked(key(this.userId, 'routes'), routes)) {
      throw new Error('Route library full. Delete a saved route to free space.');
    }
  }

  deleteRoute(id: string): void {
    if (!writeJSONChecked(key(this.userId, 'routes'), this.listRoutes().filter((r) => r.id !== id))) {
      throw new Error('Could not update route library.');
    }
  }

  getProfile(): UserProfile | null {
    return readJSON<UserProfile | null>(key(this.userId, 'profile'), null);
  }

  saveProfile(profile: UserProfile): void {
    writeJSON(key(this.userId, 'profile'), profile);
  }
}

let cached: { userId: string; repo: LocalStorageRepository } | null = null;

/** Get (or create) a repository bound to a user id. */
export function getRepository(userId: string): Repository {
  if (!cached || cached.userId !== userId) {
    cached = { userId, repo: new LocalStorageRepository(userId) };
  }
  return cached.repo;
}

export { generateId } from '@/lib/id';
