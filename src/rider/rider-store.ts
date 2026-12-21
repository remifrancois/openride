/** Local riders share the segment board. Each keeps their own ride history,
 * physics settings, FTP and library. Preserve the active identity key so a
 * rider upgrading from an earlier release keeps access to existing rides. */

import { create } from 'zustand';
import { readJSON, readString, writeJSONChecked, writeString } from '@/lib/storage';
import { getRepository } from '@/models/repository';
import type { UserProfile } from '@/models/types';

/** Storage key for the rider identity (kept from previous releases). */
export const RIDER_KEY = 'openride-core-user';

export interface Rider {
  id: string;
  email: string;
  name: string;
}

const DEFAULT_NAME = 'Rider';
const LOCAL_EMAIL = 'rider@openride.local';
const ROSTER_KEY = 'openride-core-riders';

function roster(active: Rider): Rider[] {
  const saved = readJSON<Rider[]>(ROSTER_KEY, []);
  const others = Array.isArray(saved) ? saved.filter(r => r?.id && typeof r.id === 'string' &&
    r.id !== active.id && typeof r.name === 'string' && typeof r.email === 'string') : [];
  return [active, ...others];
}

function newRiderId(): string {
  // crypto.randomUUID is available in every browser that runs the app.
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `rider_${uuid}`;
}

function persistRider(rider: Rider): void {
  writeString(RIDER_KEY, JSON.stringify(rider));
}

/**
 * Load the persisted rider, or provision a new one. Also accepts identities
 * written by previous releases (dev auth ids like `dev_xxx`) so existing
 * local data stays attached.
 */
function loadOrProvisionRider(): Rider {
  const raw = readString(RIDER_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<Rider>;
      if (typeof parsed.id === 'string' && parsed.id.length > 0) {
        return {
          id: parsed.id,
          email: typeof parsed.email === 'string' && parsed.email ? parsed.email : LOCAL_EMAIL,
          name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : DEFAULT_NAME,
        };
      }
    } catch {
      /* corrupt — provision a fresh identity below */
    }
  }
  const rider: Rider = { id: newRiderId(), email: LOCAL_EMAIL, name: DEFAULT_NAME };
  persistRider(rider);
  return rider;
}

/** Make sure the rider has a persisted performance profile (physics inputs). */
function ensureProfile(rider: Rider): UserProfile {
  const repo = getRepository(rider.id);
  const existing = repo.getProfile();
  if (existing) return existing;
  const profile: UserProfile = {
    id: rider.id,
    email: rider.email,
    name: rider.name,
    riderWeightKg: 75,
    bikeWeightKg: 8,
    units: 'metric',
    ftpWatts: 220,
    createdAt: new Date().toISOString(),
  };
  repo.saveProfile(profile);
  return profile;
}

export interface RiderStore {
  /** Always present — provisioned synchronously on first access. */
  user: Rider;
  /** Rename the rider (shown in the HUD, races and activity exports). */
  setName: (name: string) => void;
  riders: Rider[];
  select: (choice: { id: string } | { name: string }) => void;
}

export const useRiderStore = create<RiderStore>((set, get) => {
  const rider = loadOrProvisionRider();
  ensureProfile(rider);

  return {
    user: rider,
    riders: roster(rider),
    select(choice) {
      const current = get().user;
      const all = roster(current);
      const rider = 'id' in choice ? all.find(r => r.id === choice.id)
        : { id: newRiderId(), email: LOCAL_EMAIL, name: choice.name.trim().slice(0, 40) };
      if (!rider?.name) throw new Error('Enter a rider name.');
      if ('name' in choice && all.some(r => r.name.toLowerCase() === rider.name.toLowerCase())) {
        throw new Error('Choose a different name for the new rider.');
      }
      const riders = [rider, ...all.filter(r => r.id !== rider.id)];
      if (!writeJSONChecked(ROSTER_KEY, riders) || !writeJSONChecked(RIDER_KEY, rider)) {
        throw new Error('Could not save this rider. Check browser storage.');
      }
      ensureProfile(rider);
      set({ user: rider, riders });
    },
    setName(name: string) {
      const trimmed = name.trim().slice(0, 40);
      if (!trimmed) return;
      const user = { ...get().user, name: trimmed };
      persistRider(user);
      const repo = getRepository(user.id);
      const profile = repo.getProfile();
      if (profile) repo.saveProfile({ ...profile, name: trimmed });
      const riders = roster(user);
      writeJSONChecked(ROSTER_KEY, riders);
      set({ user, riders });
    },
  };
});
