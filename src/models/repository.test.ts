/**
 * Repository tests for the v3 storage layout: async activity blob API
 * (IndexedDB-backed in browsers; these run on the localStorage fallback since
 * jsdom has no IndexedDB — the exact path old browsers use), index integrity,
 * and routeId denormalization for the PR ghost.
 */
import { addEffort, listEfforts } from '@/segments/segment-store';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getRepository, generateId } from './repository';
import type { Activity } from './types';

function makeActivity(id: string, routeId?: string): Activity {
  return {
    id,
    userId: 'u1',
    title: 'Ride ' + id,
    mode: 'route',
    startedAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
    routeId,
    summary: {
      distanceKm: 10,
      durationMs: 1200_000,
      movingTimeMs: 1100_000,
      avgSpeedKmh: 30,
      maxSpeedKmh: 45,
      avgPowerW: 200,
      maxPowerW: 400,
      normalizedPowerW: 210,
      elevationGainM: 100,
      elevationLossM: 100,
      minElevationM: 0,
      maxElevationM: 100,
      avgGradePercent: 0,
      maxGradePercent: 5,
      energyKJ: 240,
      caloriesKcal: 240,
    },
    samples: [],
    routeCoords: [],
    deviceIds: ['mock'],
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('repository v3 (async activity blobs)', () => {
  it('saves, lists, gets and deletes an activity', async () => {
    const repo = getRepository('u1');
    await repo.saveActivity(makeActivity('a1', 'route-x'));

    const index = repo.listActivities();
    expect(index).toHaveLength(1);
    expect(index[0].routeId).toBe('route-x'); // denormalized for the ghost

    const full = await repo.getActivity('a1');
    expect(full?.title).toBe('Ride a1');

    await repo.deleteActivity('a1');
    expect(repo.listActivities()).toHaveLength(0);
    expect(await repo.getActivity('a1')).toBeNull();
  });

  it('deletes only the efforts belonging to this ride and rider', async () => {
    const repo = getRepository('u1');
    await repo.saveActivity(makeActivity('a1'));
    for (const [userId, activityId] of [['u1', 'a1'], ['u2', 'a1'], ['u1', 'a2']]) {
      addEffort({ id: userId + activityId, segmentId: 'seg', userId, activityId, userName: userId,
        timeMs: 2000, avgPowerW: 220, avgSpeedKmh: 30, date: new Date().toISOString() });
    }
    await repo.deleteActivity('a1');
    expect(listEfforts().map(e => e.id)).toEqual(['u2a1', 'u1a2']);
  });

  it('reports an index quota failure after a successful blob write', async () => {
    const original = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key, value) {
      if (key.endsWith('activities-index')) throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, key, value);
    });
    try {
      await expect(getRepository('u1').saveActivity(makeActivity('a1'))).rejects.toThrow('history');
      expect(getRepository('u1').listActivities()).toHaveLength(0);
    } finally { spy.mockRestore(); }
  });

  it('replaces an existing activity in the index (no duplicates)', async () => {
    const repo = getRepository('u1');
    await repo.saveActivity(makeActivity('a1'));
    await repo.saveActivity(makeActivity('a1'));
    expect(repo.listActivities()).toHaveLength(1);
  });

  it('namespaces activities per rider', async () => {
    await getRepository('u1').saveActivity(makeActivity('a1'));
    expect(getRepository('u2').listActivities()).toHaveLength(0);
    expect(await getRepository('u2').getActivity('a1')).toBeNull();
  });

  it('generateId produces unique prefixed ids', () => {
    const a = generateId('act');
    const b = generateId('act');
    expect(a).not.toBe(b);
    expect(a.startsWith('act')).toBe(true);
  });
});
