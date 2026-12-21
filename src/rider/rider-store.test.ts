/**
 * Local rider identity tests: first-launch provisioning, persistence,
 * legacy-identity preservation (upgrades keep the rider id → activity
 * history stays attached), and rename.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RIDER_KEY } from './rider-store';

// The store provisions at module load — import dynamically per test so each
// case controls the pre-existing storage state.
async function freshStore() {
  vi.resetModules();
  const mod = await import('./rider-store');
  return mod.useRiderStore;
}

beforeEach(() => {
  localStorage.clear();
});

describe('rider provisioning', () => {
  it('creates and persists a rider on first launch', async () => {
    const useRiderStore = await freshStore();
    const { user } = useRiderStore.getState();
    expect(user.id).toMatch(/^rider_/);
    expect(user.name).toBe('Rider');
    const persisted = JSON.parse(localStorage.getItem(RIDER_KEY)!);
    expect(persisted.id).toBe(user.id);
  });

  it('creates a performance profile for the new rider', async () => {
    const useRiderStore = await freshStore();
    const { user } = useRiderStore.getState();
    const { getRepository } = await import('@/models/repository');
    const profile = getRepository(user.id).getProfile();
    expect(profile).not.toBeNull();
    expect(profile!.riderWeightKg).toBe(75);
    expect(profile!.ftpWatts).toBe(220);
  });

  it('keeps a legacy identity (previous releases) so local data stays attached', async () => {
    localStorage.setItem(
      RIDER_KEY,
      JSON.stringify({ id: 'dev_abc123', email: 'alex@example.com', name: 'Alex' }),
    );
    const useRiderStore = await freshStore();
    const { user } = useRiderStore.getState();
    expect(user.id).toBe('dev_abc123');
    expect(user.name).toBe('Alex');
  });

  it('recovers from corrupt persisted identity', async () => {
    localStorage.setItem(RIDER_KEY, '{not json');
    const useRiderStore = await freshStore();
    expect(useRiderStore.getState().user.id).toMatch(/^rider_/);
  });
});

describe('rename', () => {
  it('renames, persists, and syncs the profile', async () => {
    const useRiderStore = await freshStore();
    useRiderStore.getState().setName('  Jeanne  ');
    const { user } = useRiderStore.getState();
    expect(user.name).toBe('Jeanne');
    expect(JSON.parse(localStorage.getItem(RIDER_KEY)!).name).toBe('Jeanne');
    const { getRepository } = await import('@/models/repository');
    expect(getRepository(user.id).getProfile()!.name).toBe('Jeanne');
  });

  it('ignores empty names and caps length at 40', async () => {
    const useRiderStore = await freshStore();
    useRiderStore.getState().setName('   ');
    expect(useRiderStore.getState().user.name).toBe('Rider');
    useRiderStore.getState().setName('x'.repeat(80));
    expect(useRiderStore.getState().user.name).toHaveLength(40);
  });
});
